<?php
/**
 * Minimal stand-ins for the WordPress and WooCommerce functions the plugin uses,
 * so its logic can run under PHPUnit and a tiny PHP server without a WordPress install.
 * State (options, transients, orders) lives in a JSON file so the test and the server share it.
 */

define( 'ABSPATH', __DIR__ . '/' );
define( 'MINUTE_IN_SECONDS', 60 );
define( 'DAY_IN_SECONDS', 86400 );
define( 'CODSURE_VERSION', 'test' );
define( 'CODSURE_FILE', dirname( __DIR__ ) . '/codsure/codsure.php' );
define( 'CODSURE_DIR', dirname( __DIR__ ) . '/codsure/' );

$GLOBALS['cs_hooks'] = array();

function cs_state_file() {
	return getenv( 'CODSURE_STATE' ) ?: sys_get_temp_dir() . '/codsure-state.json';
}
function cs_load() {
	$f = cs_state_file();
	$s = is_file( $f ) ? json_decode( file_get_contents( $f ), true ) : null;
	return is_array( $s ) ? $s : array( 'options' => array(), 'transients' => array(), 'orders' => array() );
}
function cs_save( $s ) {
	file_put_contents( cs_state_file(), json_encode( $s ), LOCK_EX );
}
function cs_reset() {
	cs_save( array( 'options' => array(), 'transients' => array(), 'orders' => array() ) );
}

// ---- hooks ----
function add_action( $hook, $cb, $prio = 10, $args = 1 ) { $GLOBALS['cs_hooks'][ $hook ][] = array( $cb, $args ); return true; }
function add_filter( $hook, $cb, $prio = 10, $args = 1 ) { return add_action( $hook, $cb, $prio, $args ); }
function do_action( $hook, ...$a ) {
	foreach ( $GLOBALS['cs_hooks'][ $hook ] ?? array() as $h ) { call_user_func_array( $h[0], array_slice( $a, 0, $h[1] ) ); }
}
function apply_filters( $hook, $v, ...$a ) {
	foreach ( $GLOBALS['cs_hooks'][ $hook ] ?? array() as $h ) { $v = call_user_func_array( $h[0], array_slice( array_merge( array( $v ), $a ), 0, $h[1] ) ); }
	return $v;
}

// ---- options / transients ----
function get_option( $k, $d = false ) { $s = cs_load(); return array_key_exists( $k, $s['options'] ) ? $s['options'][ $k ] : $d; }
function update_option( $k, $v ) { $s = cs_load(); $s['options'][ $k ] = $v; cs_save( $s ); return true; }
function get_transient( $k ) {
	$s = cs_load();
	if ( ! isset( $s['transients'][ $k ] ) || $s['transients'][ $k ][1] < time() ) { return false; }
	return $s['transients'][ $k ][0];
}
function set_transient( $k, $v, $ttl ) { $s = cs_load(); $s['transients'][ $k ] = array( $v, time() + $ttl ); cs_save( $s ); return true; }

// ---- i18n / escaping / misc ----
function __( $t, $d = '' ) { return $t; }
function _x( $t, $c, $d = '' ) { return $t; }
function _n( $s, $p, $n, $d = '' ) { return 1 === (int) $n ? $s : $p; }
function esc_html( $t ) { return htmlspecialchars( (string) $t, ENT_QUOTES ); }
function esc_attr( $t ) { return esc_html( $t ); }
function esc_url( $t ) { return (string) $t; }
function esc_html__( $t, $d = '' ) { return esc_html( $t ); }
function esc_attr__( $t, $d = '' ) { return esc_html( $t ); }
function esc_html_e( $t, $d = '' ) { echo esc_html( $t ); }
function sanitize_text_field( $t ) { return trim( strip_tags( (string) $t ) ); }
function absint( $n ) { return abs( (int) $n ); }
function wp_json_encode( $d ) { return json_encode( $d ); }
function wp_parse_url( $u, $c = -1 ) { return parse_url( $u, $c ); }
function rest_url( $p ) { return rtrim( getenv( 'CODSURE_SITE_URL' ) ?: 'http://127.0.0.1:8099', '/' ) . '/wp-json/' . $p; }

class WP_Error {
	private $code; private $msg; private $data;
	public function __construct( $c = '', $m = '', $d = null ) { $this->code = $c; $this->msg = $m; $this->data = $d; }
	public function get_error_message() { return $this->msg; }
	public function get_error_code() { return $this->code; }
	public function get_error_data() { return $this->data; }
}
function is_wp_error( $x ) { return $x instanceof WP_Error; }

class WP_REST_Response {
	public $data; public $status;
	public function __construct( $d = null, $s = 200 ) { $this->data = $d; $this->status = $s; }
	public function get_status() { return $this->status; }
	public function get_data() { return $this->data; }
}
class WP_REST_Request {
	private $body; private $headers = array();
	public function __construct( $body, array $headers ) {
		$this->body = $body;
		foreach ( $headers as $k => $v ) { $this->headers[ str_replace( '-', '_', strtolower( $k ) ) ] = $v; }
	}
	public function get_body() { return $this->body; }
	public function get_header( $k ) { $k = str_replace( '-', '_', strtolower( $k ) ); return $this->headers[ $k ] ?? null; }
}

// HTTP through curl (stands in for the WordPress HTTP API).
function wp_remote_request( $url, $args ) {
	$ch = curl_init( $url );
	$h  = array();
	foreach ( $args['headers'] as $k => $v ) { $h[] = "$k: $v"; }
	curl_setopt_array( $ch, array(
		CURLOPT_CUSTOMREQUEST  => $args['method'],
		CURLOPT_HTTPHEADER     => $h,
		CURLOPT_RETURNTRANSFER => true,
		CURLOPT_TIMEOUT        => $args['timeout'],
		CURLOPT_NOPROXY        => '127.0.0.1,localhost',
	) );
	if ( null !== $args['body'] ) { curl_setopt( $ch, CURLOPT_POSTFIELDS, $args['body'] ); }
	$body = curl_exec( $ch );
	if ( false === $body ) { $e = curl_error( $ch ); curl_close( $ch ); return new WP_Error( 'http_request_failed', $e ); }
	$code = curl_getinfo( $ch, CURLINFO_RESPONSE_CODE );
	curl_close( $ch );
	return array( 'response' => array( 'code' => $code ), 'body' => $body );
}
function wp_remote_retrieve_response_code( $r ) { return $r['response']['code']; }
function wp_remote_retrieve_body( $r ) { return $r['body']; }

// ---- WooCommerce stand-ins ----
class WC_Order {
	public $data;
	public function __construct( array $data ) { $this->data = $data + array( 'status' => 'pending', 'meta' => array(), 'notes' => array() ); }
	public function get_id() { return $this->data['id']; }
	public function get_order_number() { return (string) $this->data['id']; }
	public function get_total() { return $this->data['total']; }
	public function get_currency() { return $this->data['currency'] ?? 'BDT'; }
	public function get_status() { return $this->data['status']; }
	public function has_status( $s ) { return in_array( $this->data['status'], (array) $s, true ); }
	public function get_payment_method() { return $this->data['payment_method'] ?? 'cod'; }
	public function get_customer_ip_address() { return $this->data['ip'] ?? ''; }
	public function __call( $name, $args ) {
		if ( preg_match( '/^get_(billing|shipping)_(.+)$/', $name, $m ) ) { return $this->data[ $m[1] ][ $m[2] ] ?? ''; }
		throw new BadMethodCallException( $name );
	}
	public function get_meta( $k ) { return $this->data['meta'][ $k ] ?? ''; }
	public function update_meta_data( $k, $v ) { $this->data['meta'][ $k ] = $v; }
	public function add_order_note( $n ) { $this->data['notes'][] = $n; $this->save(); }
	public function save() { $s = cs_load(); $s['orders'][ $this->get_id() ] = $this->data; cs_save( $s ); }
	public function update_status( $to, $note = '' ) {
		$from = $this->data['status'];
		$this->data['status'] = $to;
		if ( $note ) { $this->data['notes'][] = $note; }
		$this->save();
		do_action( 'woocommerce_order_status_' . $to, $this->get_id(), $this );
		do_action( 'woocommerce_order_status_changed', $this->get_id(), $from, $to, $this );
	}
}
function wc_get_order( $id ) {
	$s = cs_load();
	return isset( $s['orders'][ $id ] ) ? new WC_Order( $s['orders'][ $id ] ) : false;
}

require_once CODSURE_DIR . 'includes/class-codsure-signer.php';
require_once CODSURE_DIR . 'includes/class-codsure-client.php';
require_once CODSURE_DIR . 'includes/class-codsure-settings.php';
require_once CODSURE_DIR . 'includes/class-codsure-orders.php';
require_once CODSURE_DIR . 'includes/class-codsure-callback.php';
require_once CODSURE_DIR . 'includes/class-codsure-admin.php';

// Wire only the hooks these tests exercise.
add_action( 'woocommerce_order_status_changed', array( 'CODSure_Orders', 'on_status_changed' ), 20, 4 );
