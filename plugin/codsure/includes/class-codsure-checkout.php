<?php
/**
 * Checkout: optionally hide cash on delivery for blocklisted and very high-risk buyers.
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Checkout {
	public static function init() {
		if ( 'yes' !== CODSure_Settings::get()['hide_cod'] ) {
			return;
		}
		add_filter( 'woocommerce_available_payment_gateways', array( __CLASS__, 'filter_gateways' ) );
		add_action( 'woocommerce_after_checkout_validation', array( __CLASS__, 'validate_classic' ), 10, 2 );
		add_action( 'woocommerce_store_api_checkout_update_order_from_request', array( __CLASS__, 'validate_blocks' ), 10, 2 );
	}

	/** Ask the service whether to offer COD. Cached for 10 minutes; fails open. */
	public static function should_hide( $phone, $email ) {
		if ( '' === (string) $phone && '' === (string) $email ) {
			return false;
		}
		$ip  = class_exists( 'WC_Geolocation' ) ? WC_Geolocation::get_ip_address() : '';
		$key = 'codsure_pc_' . md5( $phone . '|' . $email . '|' . $ip );
		$hit = get_transient( $key );
		if ( false !== $hit ) {
			return 'hide' === $hit;
		}
		$r = CODSure_Client::from_settings()->precheck( array( 'phone' => $phone, 'email' => $email, 'ip' => $ip ) );
		if ( is_wp_error( $r ) ) {
			return false;
		}
		$hide = ! empty( $r['hide_cod'] );
		set_transient( $key, $hide ? 'hide' : 'show', 10 * MINUTE_IN_SECONDS );
		return $hide;
	}

	public static function filter_gateways( $gateways ) {
		if ( is_admin() || ! isset( $gateways['cod'] ) || ! function_exists( 'WC' ) || ! WC()->customer ) {
			return $gateways;
		}
		if ( self::should_hide( WC()->customer->get_billing_phone(), WC()->customer->get_billing_email() ) ) {
			unset( $gateways['cod'] );
		}
		return $gateways;
	}

	public static function message() {
		return __( 'Cash on delivery is not available for this order. Please choose another payment method or contact us.', 'codsure' );
	}

	public static function validate_classic( $data, $errors ) {
		if ( isset( $data['payment_method'] ) && 'cod' === $data['payment_method']
			&& self::should_hide( isset( $data['billing_phone'] ) ? $data['billing_phone'] : '', isset( $data['billing_email'] ) ? $data['billing_email'] : '' ) ) {
			$errors->add( 'codsure_cod_unavailable', self::message() );
		}
	}

	public static function validate_blocks( $order, $request ) {
		if ( 'cod' === $order->get_payment_method() && self::should_hide( $order->get_billing_phone(), $order->get_billing_email() ) ) {
			throw new \Automattic\WooCommerce\StoreApi\Exceptions\RouteException( 'codsure_cod_unavailable', esc_html( self::message() ), 400 );
		}
	}
}
