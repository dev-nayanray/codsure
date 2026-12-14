<?php
/**
 * REST endpoint the CODSure service calls when a buyer confirms, cancels, or an order expires.
 * POST /wp-json/codsure/v1/callback  (signed with the store's API secret)
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Callback {
	const SIGN_PATH = '/codsure/v1/callback';

	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
	}

	public static function routes() {
		register_rest_route(
			'codsure/v1',
			'/callback',
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'handle' ),
				// Authenticated by the HMAC signature inside handle().
				'permission_callback' => '__return_true',
			)
		);
	}

	public static function remember_nonce( $nonce ) {
		$key = 'codsure_n_' . md5( $nonce );
		if ( get_transient( $key ) ) {
			return false;
		}
		set_transient( $key, 1, 15 * MINUTE_IN_SECONDS );
		return true;
	}

	/**
	 * @param WP_REST_Request $request
	 */
	public static function handle( $request ) {
		$body  = (string) $request->get_body();
		$check = CODSure_Signer::verify(
			CODSure_Settings::get()['api_secret'],
			(string) $request->get_header( 'x_codsure_timestamp' ),
			(string) $request->get_header( 'x_codsure_nonce' ),
			(string) $request->get_header( 'x_codsure_signature' ),
			'POST',
			self::SIGN_PATH,
			$body,
			null,
			array( __CLASS__, 'remember_nonce' )
		);
		if ( true !== $check ) {
			return new WP_REST_Response( array( 'error' => $check ), 401 );
		}
		$data  = json_decode( $body, true );
		$event = isset( $data['event'] ) ? (string) $data['event'] : '';
		$order = isset( $data['wc_order_id'] ) ? wc_get_order( absint( $data['wc_order_id'] ) ) : false;
		if ( ! $order ) {
			return new WP_REST_Response( array( 'error' => 'order_not_found' ), 404 );
		}
		// The code ties the callback to the order we registered; reject mismatches.
		if ( ! isset( $data['code'] ) || ! hash_equals( (string) $order->get_meta( '_codsure_code' ), (string) $data['code'] ) ) {
			return new WP_REST_Response( array( 'error' => 'code_mismatch' ), 409 );
		}
		if ( ! in_array( $event, array( 'confirmed', 'cancelled', 'expired', 'remind' ), true ) ) {
			return new WP_REST_Response( array( 'error' => 'unknown_event' ), 400 );
		}
		$changed = CODSure_Orders::apply_remote_event( $order, $event, isset( $data['method'] ) ? (string) $data['method'] : '' );
		return new WP_REST_Response( array( 'ok' => true, 'changed' => $changed, 'status' => $order->get_status() ), 200 );
	}
}
