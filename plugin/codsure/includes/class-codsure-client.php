<?php
/**
 * HTTP client for the CODSure service.
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Client {
	/** @var string */
	private $api_url;
	/** @var string */
	private $key;
	/** @var string */
	private $secret;

	public function __construct( $api_url, $key, $secret ) {
		$this->api_url = rtrim( (string) $api_url, '/' );
		$this->key     = (string) $key;
		$this->secret  = (string) $secret;
	}

	public static function from_settings() {
		$s = CODSure_Settings::get();
		return new self( $s['api_url'], $s['api_key'], $s['api_secret'] );
	}

	public function is_configured() {
		return '' !== $this->api_url && '' !== $this->key && '' !== $this->secret;
	}

	/**
	 * @return array|WP_Error Decoded JSON on success.
	 */
	public function request( $method, $path, $data = null, $timeout = 6 ) {
		if ( ! $this->is_configured() ) {
			return new WP_Error( 'codsure_not_configured', __( 'CODSure is not connected yet.', 'codsure' ) );
		}
		$url   = $this->api_url . $path;
		$parts = wp_parse_url( $url );
		$sign  = ( isset( $parts['path'] ) ? $parts['path'] : '/' ) . ( isset( $parts['query'] ) ? '?' . $parts['query'] : '' );
		$body  = null === $data ? '' : wp_json_encode( $data );
		$ts    = (string) time();
		$nonce = CODSure_Signer::nonce();

		$response = wp_remote_request(
			$url,
			array(
				'method'  => strtoupper( $method ),
				'timeout' => $timeout,
				'headers' => array(
					'Content-Type'        => 'application/json',
					'X-CODSure-Key'       => $this->key,
					'X-CODSure-Timestamp' => $ts,
					'X-CODSure-Nonce'     => $nonce,
					'X-CODSure-Signature' => CODSure_Signer::sign( $this->secret, $ts, $nonce, $method, $sign, $body ),
					'User-Agent'          => 'CODSure-WP/' . ( defined( 'CODSURE_VERSION' ) ? CODSURE_VERSION : 'dev' ),
				),
				'body'    => 'GET' === strtoupper( $method ) ? null : $body,
			)
		);
		if ( is_wp_error( $response ) ) {
			return $response;
		}
		$code    = (int) wp_remote_retrieve_response_code( $response );
		$decoded = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		if ( $code < 200 || $code >= 300 ) {
			$msg = is_array( $decoded ) && isset( $decoded['error'] ) ? $decoded['error'] : 'http_' . $code;
			return new WP_Error( 'codsure_http_' . $code, $msg, array( 'status' => $code ) );
		}
		return is_array( $decoded ) ? $decoded : array();
	}

	public function register_order( array $payload ) {
		return $this->request( 'POST', '/v1/orders', $payload, 6 );
	}

	public function order_status( $code ) {
		return $this->request( 'GET', '/v1/orders/' . rawurlencode( $code ) );
	}

	public function report_status( $code, $status, $method = 'staff' ) {
		return $this->request( 'POST', '/v1/orders/' . rawurlencode( $code ) . '/status', array( 'status' => $status, 'method' => $method ) );
	}

	public function precheck( array $who ) {
		return $this->request( 'POST', '/v1/precheck', $who, 3 );
	}

	public function store() {
		return $this->request( 'GET', '/v1/store' );
	}
}
