<?php
/**
 * Order side: custom statuses, holding COD orders, the thank-you box, emails and status sync.
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Orders {
	const STATUS_PENDING = 'cod-pending';
	const STATUS_REFUSED = 'cod-refused';

	/** True while we apply a change that came from the service, so we don't echo it back. */
	public static $applying_remote = false;

	public static function init() {
		add_action( 'init', array( __CLASS__, 'register_statuses' ) );
		add_filter( 'wc_order_statuses', array( __CLASS__, 'add_statuses' ) );
		add_filter( 'woocommerce_cod_process_payment_order_status', array( __CLASS__, 'hold_cod_order' ), 20, 2 );
		// Reserve stock while we wait; WooCommerce restores it when the order is cancelled.
		add_action( 'woocommerce_order_status_' . self::STATUS_PENDING, 'wc_maybe_reduce_stock_levels' );
		add_filter( 'woocommerce_valid_order_statuses_for_cancel', array( __CLASS__, 'cancellable' ) );
		add_action( 'woocommerce_thankyou', array( __CLASS__, 'thankyou_box' ), 5 );
		add_action( 'woocommerce_order_status_changed', array( __CLASS__, 'on_status_changed' ), 20, 4 );
		add_action( 'codsure_sync_status', array( __CLASS__, 'sync_status' ), 10, 3 );
		add_action( 'codsure_poll', array( __CLASS__, 'poll_pending' ) );
		add_filter( 'woocommerce_email_classes', array( __CLASS__, 'emails' ) );
		add_filter( 'woocommerce_email_actions', array( __CLASS__, 'email_actions' ) );
	}

	public static function register_statuses() {
		register_post_status(
			'wc-' . self::STATUS_PENDING,
			array(
				'label'                     => _x( 'Awaiting COD confirmation', 'Order status', 'codsure' ),
				'public'                    => false,
				'exclude_from_search'       => false,
				'show_in_admin_all_list'    => true,
				'show_in_admin_status_list' => true,
				/* translators: %s: number of orders */
				'label_count'               => _n_noop( 'Awaiting COD confirmation <span class="count">(%s)</span>', 'Awaiting COD confirmation <span class="count">(%s)</span>', 'codsure' ),
			)
		);
		register_post_status(
			'wc-' . self::STATUS_REFUSED,
			array(
				'label'                     => _x( 'COD refused', 'Order status', 'codsure' ),
				'public'                    => false,
				'exclude_from_search'       => false,
				'show_in_admin_all_list'    => true,
				'show_in_admin_status_list' => true,
				/* translators: %s: number of orders */
				'label_count'               => _n_noop( 'COD refused <span class="count">(%s)</span>', 'COD refused <span class="count">(%s)</span>', 'codsure' ),
			)
		);
	}

	public static function add_statuses( $statuses ) {
		$out = array();
		foreach ( $statuses as $key => $label ) {
			$out[ $key ] = $label;
			if ( 'wc-pending' === $key ) {
				$out[ 'wc-' . self::STATUS_PENDING ] = _x( 'Awaiting COD confirmation', 'Order status', 'codsure' );
			}
		}
		if ( ! isset( $out[ 'wc-' . self::STATUS_PENDING ] ) ) {
			$out[ 'wc-' . self::STATUS_PENDING ] = _x( 'Awaiting COD confirmation', 'Order status', 'codsure' );
		}
		$out[ 'wc-' . self::STATUS_REFUSED ] = _x( 'COD refused', 'Order status', 'codsure' );
		return $out;
	}

	public static function cancellable( $statuses ) {
		$statuses[] = self::STATUS_PENDING;
		return $statuses;
	}

	/**
	 * Called by WooCommerce's COD gateway when the order is placed. Decides the order's first status.
	 *
	 * @param string   $status Status WooCommerce would use (processing or on-hold).
	 * @param WC_Order $order  The new order.
	 */
	public static function hold_cod_order( $status, $order ) {
		if ( ! $order instanceof WC_Order ) {
			return $status;
		}
		$client = CODSure_Client::from_settings();
		if ( ! $client->is_configured() ) {
			return $status;
		}
		$result = $client->register_order( self::payload( $order ) );
		if ( is_wp_error( $result ) ) {
			// Fail open: never lose a sale because the service is unreachable.
			$order->add_order_note( sprintf( /* translators: %s: error */ __( 'CODSure could not check this order (%s). It was not held.', 'codsure' ), $result->get_error_message() ) );
			return $status;
		}
		self::store_result( $order, $result );
		$order->save();

		$action = isset( $result['action'] ) ? $result['action'] : 'allow';
		$score  = isset( $result['risk_score'] ) ? (int) $result['risk_score'] : 0;
		if ( 'block' === $action ) {
			if ( 'cancel' === CODSure_Settings::get()['high_risk'] ) {
				$order->add_order_note( sprintf( /* translators: %d: score */ __( 'CODSure blocked this order (risk %d/100), so it was cancelled.', 'codsure' ), $score ) );
				return 'cancelled';
			}
			$order->add_order_note( sprintf( /* translators: %d: score */ __( 'CODSure flagged this order as blocked (risk %d/100). It is held for your review.', 'codsure' ), $score ) );
			return self::STATUS_PENDING;
		}
		if ( 'hold' === $action ) {
			return self::STATUS_PENDING;
		}
		if ( ! empty( $result['limit_reached'] ) ) {
			$order->add_order_note( __( 'CODSure plan limit reached this month, so this order was not checked.', 'codsure' ) );
		}
		return $status;
	}

	public static function payload( WC_Order $order ) {
		return array(
			'wc_order_id'  => (string) $order->get_id(),
			'order_number' => (string) $order->get_order_number(),
			'total'        => (string) $order->get_total(),
			'currency'     => $order->get_currency(),
			'phone'        => $order->get_billing_phone(),
			'email'        => $order->get_billing_email(),
			'ip'           => $order->get_customer_ip_address(),
			'address'      => array(
				'address_1' => $order->get_shipping_address_1() ? $order->get_shipping_address_1() : $order->get_billing_address_1(),
				'address_2' => $order->get_shipping_address_2() ? $order->get_shipping_address_2() : $order->get_billing_address_2(),
				'city'      => $order->get_shipping_city() ? $order->get_shipping_city() : $order->get_billing_city(),
				'state'     => $order->get_shipping_state() ? $order->get_shipping_state() : $order->get_billing_state(),
				'postcode'  => $order->get_shipping_postcode() ? $order->get_shipping_postcode() : $order->get_billing_postcode(),
				'country'   => $order->get_shipping_country() ? $order->get_shipping_country() : $order->get_billing_country(),
			),
			'callback_url' => rest_url( 'codsure/v1/callback' ),
		);
	}

	public static function store_result( WC_Order $order, array $r ) {
		$map = array(
			'_codsure_code'         => 'code',
			'_codsure_score'        => 'risk_score',
			'_codsure_level'        => 'risk_level',
			'_codsure_action'       => 'action',
			'_codsure_confirm_url'  => 'confirm_url',
			'_codsure_whatsapp_url' => 'whatsapp_url',
		);
		foreach ( $map as $meta => $field ) {
			if ( array_key_exists( $field, $r ) ) {
				$order->update_meta_data( $meta, null === $r[ $field ] ? '' : $r[ $field ] );
			}
		}
		if ( isset( $r['risk_reasons'] ) && is_array( $r['risk_reasons'] ) ) {
			$order->update_meta_data( '_codsure_reasons', array_map( 'sanitize_text_field', $r['risk_reasons'] ) );
		}
	}

	/** Box on the thank-you page asking the buyer to confirm. */
	public static function thankyou_box( $order_id ) {
		$order = wc_get_order( $order_id );
		if ( ! $order || ! $order->has_status( self::STATUS_PENDING ) ) {
			return;
		}
		$confirm = (string) $order->get_meta( '_codsure_confirm_url' );
		$wa      = (string) $order->get_meta( '_codsure_whatsapp_url' );
		if ( ! $confirm && ! $wa ) {
			return;
		}
		?>
		<section class="codsure-confirm" style="border:2px solid #16a34a;border-radius:12px;padding:20px;margin:0 0 24px;">
			<h2 style="margin-top:0;"><?php esc_html_e( 'One more step: please confirm your order', 'codsure' ); ?></h2>
			<p><?php esc_html_e( 'Your order is paid in cash on delivery. Confirm it now so we can ship it right away.', 'codsure' ); ?></p>
			<p>
				<?php if ( $confirm ) : ?>
					<a class="button alt" href="<?php echo esc_url( $confirm ); ?>"><?php esc_html_e( 'Confirm my order', 'codsure' ); ?></a>
				<?php endif; ?>
				<?php if ( $wa ) : ?>
					<a class="button" style="background:#25d366;color:#fff;" href="<?php echo esc_url( $wa ); ?>" target="_blank" rel="noopener"><?php esc_html_e( 'Confirm on WhatsApp', 'codsure' ); ?></a>
				<?php endif; ?>
			</p>
		</section>
		<?php
	}

	/**
	 * Apply a status that the service reports (buyer confirmed, cancelled, expired, reminder due).
	 *
	 * @return bool Whether anything changed.
	 */
	public static function apply_remote_event( WC_Order $order, $event, $method = '' ) {
		if ( ! $order->has_status( self::STATUS_PENDING ) ) {
			return false; // Staff already moved it on; their decision wins.
		}
		self::$applying_remote = true;
		try {
			switch ( $event ) {
				case 'confirmed':
					$how = 'whatsapp' === $method ? __( 'on WhatsApp', 'codsure' ) : ( 'dashboard' === $method ? __( 'in the CODSure dashboard', 'codsure' ) : __( 'with the confirmation link', 'codsure' ) );
					/* translators: %s: how the order was confirmed */
					$order->update_status( 'processing', sprintf( __( 'CODSure: order confirmed %s.', 'codsure' ), $how ) );
					return true;
				case 'cancelled':
					$order->update_status( 'cancelled', __( 'CODSure: the buyer cancelled the order.', 'codsure' ) );
					return true;
				case 'expired':
					$order->update_status( 'cancelled', __( 'CODSure: the buyer did not confirm in time, so the order was cancelled.', 'codsure' ) );
					return true;
				case 'remind':
					if ( 'yes' === CODSure_Settings::get()['send_emails'] && ! $order->get_meta( '_codsure_reminded' ) ) {
						$order->update_meta_data( '_codsure_reminded', time() );
						$order->save();
						do_action( 'codsure_send_reminder', $order->get_id(), $order );
						$order->add_order_note( __( 'CODSure: reminder sent to the buyer.', 'codsure' ) );
						return true;
					}
					return false;
			}
		} finally {
			self::$applying_remote = false;
		}
		return false;
	}

	/** Map a WooCommerce status change to what the service should learn. */
	public static function remote_status_for( $from, $to ) {
		if ( self::STATUS_REFUSED === $to ) {
			return 'refused';
		}
		if ( 'completed' === $to ) {
			return 'delivered';
		}
		if ( 'cancelled' === $to && self::STATUS_PENDING === $from ) {
			return 'cancelled';
		}
		if ( self::STATUS_PENDING === $from && in_array( $to, array( 'processing', 'on-hold' ), true ) ) {
			return 'confirmed';
		}
		return null;
	}

	public static function on_status_changed( $order_id, $from, $to, $order ) {
		if ( self::$applying_remote || ! $order instanceof WC_Order ) {
			return;
		}
		$code   = (string) $order->get_meta( '_codsure_code' );
		$remote = self::remote_status_for( $from, $to );
		if ( '' === $code || null === $remote ) {
			return;
		}
		// Report straight away so the next order from this buyer is scored with it.
		// Only a failed report is queued for a retry in the background.
		$res = CODSure_Client::from_settings()->report_status( $code, $remote, 'staff' );
		if ( ! is_wp_error( $res ) || 409 === (int) ( $res->get_error_data()['status'] ?? 0 ) ) {
			return;
		}
		if ( function_exists( 'as_enqueue_async_action' ) ) {
			as_enqueue_async_action( 'codsure_sync_status', array( $order_id, $code, $remote ), 'codsure' );
		} else {
			self::sync_status( $order_id, $code, $remote );
		}
	}

	/** Background retry of a status report that failed. */
	public static function sync_status( $order_id, $code, $remote ) {
		$res = CODSure_Client::from_settings()->report_status( $code, $remote, 'staff' );
		if ( is_wp_error( $res ) && 409 !== (int) ( $res->get_error_data()['status'] ?? 0 ) ) {
			$order = wc_get_order( $order_id );
			if ( $order ) {
				/* translators: %s: error */
				$order->add_order_note( sprintf( __( 'CODSure: could not send the status update (%s).', 'codsure' ), $res->get_error_message() ) );
			}
		}
	}

	/** Hourly fallback for stores whose firewall blocks the service's callbacks. */
	public static function poll_pending() {
		$client = CODSure_Client::from_settings();
		if ( ! $client->is_configured() ) {
			return;
		}
		$orders = wc_get_orders(
			array(
				'status'       => array( self::STATUS_PENDING ),
				'limit'        => 50,
				'date_created' => '>' . ( time() - 8 * DAY_IN_SECONDS ),
				'return'       => 'objects',
			)
		);
		foreach ( $orders as $order ) {
			$code = (string) $order->get_meta( '_codsure_code' );
			if ( '' === $code ) {
				continue;
			}
			$r = $client->order_status( $code );
			if ( is_wp_error( $r ) || empty( $r['status'] ) ) {
				continue;
			}
			if ( in_array( $r['status'], array( 'confirmed', 'cancelled', 'expired' ), true ) ) {
				self::apply_remote_event( $order, $r['status'], isset( $r['confirm_method'] ) ? (string) $r['confirm_method'] : '' );
			}
		}
	}

	public static function emails( $emails ) {
		require_once CODSURE_DIR . 'includes/class-codsure-email.php';
		$emails['CODSure_Email_Confirm'] = new CODSure_Email_Confirm();

		// Let the usual emails fire for our status: admin "new order" when the order is held,
		// buyer "processing" once it's confirmed.
		if ( isset( $emails['WC_Email_New_Order'] ) ) {
			add_action( 'woocommerce_order_status_pending_to_' . self::STATUS_PENDING . '_notification', array( $emails['WC_Email_New_Order'], 'trigger' ), 10, 2 );
		}
		if ( isset( $emails['WC_Email_Customer_Processing_Order'] ) ) {
			add_action( 'woocommerce_order_status_' . self::STATUS_PENDING . '_to_processing_notification', array( $emails['WC_Email_Customer_Processing_Order'], 'trigger' ), 10, 2 );
		}
		return $emails;
	}

	public static function email_actions( $actions ) {
		$actions[] = 'woocommerce_order_status_pending_to_' . self::STATUS_PENDING;
		$actions[] = 'woocommerce_order_status_' . self::STATUS_PENDING . '_to_processing';
		$actions[] = 'codsure_send_reminder';
		return $actions;
	}
}
