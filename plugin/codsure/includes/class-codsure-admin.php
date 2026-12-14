<?php
/**
 * Admin: risk column in the orders list, risk box on the order screen, order actions.
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Admin {
	public static function init() {
		// Orders list (legacy posts screen and HPOS screen).
		add_filter( 'manage_edit-shop_order_columns', array( __CLASS__, 'add_column' ), 20 );
		add_action( 'manage_shop_order_posts_custom_column', array( __CLASS__, 'render_column_legacy' ), 10, 2 );
		add_filter( 'manage_woocommerce_page_wc-orders_columns', array( __CLASS__, 'add_column' ), 20 );
		add_action( 'manage_woocommerce_page_wc-orders_custom_column', array( __CLASS__, 'render_column' ), 10, 2 );

		add_action( 'add_meta_boxes', array( __CLASS__, 'meta_box' ) );
		add_filter( 'woocommerce_order_actions', array( __CLASS__, 'order_actions' ), 10, 2 );
		add_action( 'woocommerce_order_action_codsure_confirm_phone', array( __CLASS__, 'action_confirm' ) );
		add_action( 'woocommerce_order_action_codsure_mark_refused', array( __CLASS__, 'action_refused' ) );
		add_filter( 'bulk_actions-edit-shop_order', array( __CLASS__, 'bulk_actions' ) );
		add_filter( 'bulk_actions-woocommerce_page_wc-orders', array( __CLASS__, 'bulk_actions' ) );
		add_action( 'admin_head', array( __CLASS__, 'styles' ) );
	}

	public static function add_column( $columns ) {
		$out = array();
		foreach ( $columns as $key => $label ) {
			$out[ $key ] = $label;
			if ( 'order_status' === $key ) {
				$out['codsure_risk'] = __( 'COD risk', 'codsure' );
			}
		}
		if ( ! isset( $out['codsure_risk'] ) ) {
			$out['codsure_risk'] = __( 'COD risk', 'codsure' );
		}
		return $out;
	}

	public static function render_column_legacy( $column, $post_id ) {
		if ( 'codsure_risk' === $column ) {
			self::render_column( $column, wc_get_order( $post_id ) );
		}
	}

	public static function render_column( $column, $order ) {
		if ( 'codsure_risk' !== $column || ! $order instanceof WC_Order ) {
			return;
		}
		echo self::badge( $order ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in badge().
	}

	public static function badge( WC_Order $order ) {
		$level = (string) $order->get_meta( '_codsure_level' );
		if ( '' === $level ) {
			return '<span class="codsure-badge codsure-none">&ndash;</span>';
		}
		$score = (int) $order->get_meta( '_codsure_score' );
		$names = array(
			'low'    => __( 'Low', 'codsure' ),
			'medium' => __( 'Medium', 'codsure' ),
			'high'   => __( 'High', 'codsure' ),
		);
		return sprintf(
			'<span class="codsure-badge codsure-%1$s" title="%2$s">%3$s %4$d</span>',
			esc_attr( $level ),
			esc_attr( implode( ', ', (array) $order->get_meta( '_codsure_reasons' ) ) ),
			esc_html( isset( $names[ $level ] ) ? $names[ $level ] : $level ),
			$score
		);
	}

	public static function meta_box() {
		$screen = 'shop_order';
		if ( function_exists( 'wc_get_page_screen_id' ) && class_exists( \Automattic\WooCommerce\Internal\DataStores\Orders\CustomOrdersTableController::class )
			&& wc_get_container()->get( \Automattic\WooCommerce\Internal\DataStores\Orders\CustomOrdersTableController::class )->custom_orders_table_usage_is_enabled() ) {
			$screen = wc_get_page_screen_id( 'shop-order' );
		}
		add_meta_box( 'codsure-risk', __( 'CODSure', 'codsure' ), array( __CLASS__, 'render_box' ), $screen, 'side', 'high' );
	}

	public static function render_box( $post_or_order ) {
		$order = $post_or_order instanceof WC_Order ? $post_or_order : wc_get_order( $post_or_order->ID );
		if ( ! $order || ! $order->get_meta( '_codsure_code' ) ) {
			echo '<p>' . esc_html__( 'Not checked by CODSure.', 'codsure' ) . '</p>';
			return;
		}
		echo '<p>' . self::badge( $order ) . '</p>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		$reasons = (array) $order->get_meta( '_codsure_reasons' );
		if ( $reasons ) {
			echo '<ul style="margin:0 0 8px 16px;list-style:disc;">';
			foreach ( $reasons as $r ) {
				echo '<li>' . esc_html( self::reason_label( $r ) ) . '</li>';
			}
			echo '</ul>';
		}
		/* translators: %s: confirmation code */
		echo '<p class="description">' . esc_html( sprintf( __( 'Code: %s', 'codsure' ), $order->get_meta( '_codsure_code' ) ) ) . '</p>';
		if ( $order->has_status( CODSure_Orders::STATUS_PENDING ) ) {
			echo '<p class="description">' . esc_html__( 'Use the order actions menu to mark it confirmed by phone.', 'codsure' ) . '</p>';
		}
	}

	public static function reason_label( $reason ) {
		$parts = explode( ':', (string) $reason, 2 );
		$n     = isset( $parts[1] ) ? (int) $parts[1] : 0;
		$map   = array(
			'phone_invalid'              => __( 'Phone number is not valid', 'codsure' ),
			'phone_looks_fake'           => __( 'Phone number looks made up', 'codsure' ),
			/* translators: %d: count */
			'refused_before'             => sprintf( _n( 'Refused %d earlier parcel', 'Refused %d earlier parcels', $n, 'codsure' ), $n ),
			/* translators: %d: count */
			'cancelled_before'           => sprintf( _n( '%d earlier order cancelled or not confirmed', '%d earlier orders cancelled or not confirmed', $n, 'codsure' ), $n ),
			/* translators: %d: count */
			'repeat_orders_24h'          => sprintf( _n( '%d other order from this phone today', '%d other orders from this phone today', $n, 'codsure' ), $n ),
			'same_ip_orders_1h'          => __( 'Several orders from the same connection in an hour', 'codsure' ),
			'address_quality'            => __( 'Address looks incomplete', 'codsure' ),
			'disposable_email'           => __( 'Throwaway email address', 'codsure' ),
			'order_value_unusually_high' => __( 'Much bigger than your usual order', 'codsure' ),
			/* translators: %d: count */
			'good_history'               => sprintf( _n( '%d earlier order delivered', '%d earlier orders delivered', $n, 'codsure' ), $n ),
			'new_customer'               => __( 'First order from this phone', 'codsure' ),
			'blocklisted_phone'          => __( 'Phone is on your blocklist', 'codsure' ),
			'blocklisted_email'          => __( 'Email is on your blocklist', 'codsure' ),
			'blocklisted_ip'             => __( 'IP address is on your blocklist', 'codsure' ),
		);
		return isset( $map[ $parts[0] ] ) ? $map[ $parts[0] ] : str_replace( '_', ' ', $parts[0] );
	}

	public static function order_actions( $actions, $order = null ) {
		if ( $order instanceof WC_Order && ! $order->get_meta( '_codsure_code' ) ) {
			return $actions;
		}
		if ( ! $order || $order->has_status( CODSure_Orders::STATUS_PENDING ) ) {
			$actions['codsure_confirm_phone'] = __( 'CODSure: buyer confirmed by phone', 'codsure' );
		}
		$actions['codsure_mark_refused'] = __( 'CODSure: parcel refused at delivery', 'codsure' );
		return $actions;
	}

	public static function action_confirm( $order ) {
		if ( $order->has_status( CODSure_Orders::STATUS_PENDING ) ) {
			$order->update_status( 'processing', __( 'CODSure: confirmed by phone by staff.', 'codsure' ) );
		}
	}

	public static function action_refused( $order ) {
		$order->update_status( CODSure_Orders::STATUS_REFUSED, __( 'CODSure: parcel refused at delivery.', 'codsure' ) );
	}

	public static function bulk_actions( $actions ) {
		$actions[ 'mark_' . CODSure_Orders::STATUS_REFUSED ] = __( 'Change status to COD refused', 'codsure' );
		return $actions;
	}

	public static function styles() {
		echo '<style>.codsure-badge{display:inline-block;padding:2px 8px;border-radius:10px;font-weight:600;font-size:12px;line-height:18px}'
			. '.codsure-low{background:#e7f6ec;color:#1a7f37}.codsure-medium{background:#fff4d6;color:#8a6100}.codsure-high{background:#fde8e6;color:#b42318}'
			. '.codsure-none{color:#999}.order-status.status-cod-pending{background:#fff4d6;color:#8a6100}.order-status.status-cod-refused{background:#fde8e6;color:#b42318}</style>';
	}
}
