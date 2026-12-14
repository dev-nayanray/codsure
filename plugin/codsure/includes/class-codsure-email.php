<?php
/**
 * Email to the buyer with the confirmation link (and the one reminder).
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Email_Confirm extends WC_Email {
	/** @var bool */
	public $is_reminder = false;

	public function __construct() {
		$this->id             = 'codsure_confirm_request';
		$this->customer_email = true;
		$this->title          = __( 'COD confirmation request', 'codsure' );
		$this->description    = __( 'Sent to the buyer when a cash on delivery order is waiting for confirmation, and once more as a reminder.', 'codsure' );
		$this->placeholders   = array( '{order_number}' => '' );

		add_action( 'woocommerce_order_status_pending_to_' . CODSure_Orders::STATUS_PENDING . '_notification', array( $this, 'trigger' ), 10, 2 );
		add_action( 'codsure_send_reminder_notification', array( $this, 'trigger_reminder' ), 10, 2 );

		parent::__construct();
	}

	public function get_default_subject() {
		return __( 'Please confirm your order #{order_number}', 'codsure' );
	}

	public function get_default_heading() {
		return __( 'Confirm your cash on delivery order', 'codsure' );
	}

	public function trigger_reminder( $order_id, $order = false ) {
		$this->is_reminder = true;
		$this->trigger( $order_id, $order );
		$this->is_reminder = false;
	}

	public function trigger( $order_id, $order = false ) {
		if ( 'yes' !== CODSure_Settings::get()['send_emails'] ) {
			return;
		}
		$this->setup_locale();
		if ( $order_id && ! is_a( $order, 'WC_Order' ) ) {
			$order = wc_get_order( $order_id );
		}
		if ( is_a( $order, 'WC_Order' ) && $order->get_meta( '_codsure_confirm_url' ) ) {
			$this->object                         = $order;
			$this->recipient                      = $order->get_billing_email();
			$this->placeholders['{order_number}'] = $order->get_order_number();
			if ( $this->is_enabled() && $this->get_recipient() ) {
				$this->send( $this->get_recipient(), $this->get_subject(), $this->get_content(), $this->get_headers(), $this->get_attachments() );
			}
		}
		$this->restore_locale();
	}

	public function get_content_html() {
		$order   = $this->object;
		$confirm = (string) $order->get_meta( '_codsure_confirm_url' );
		$wa      = (string) $order->get_meta( '_codsure_whatsapp_url' );
		ob_start();
		do_action( 'woocommerce_email_header', $this->get_heading(), $this );
		echo '<p>' . esc_html(
			$this->is_reminder
				? __( 'Your order is still waiting for your confirmation. It will be cancelled if it is not confirmed soon.', 'codsure' )
				: __( 'Thanks for your order. Because you chose cash on delivery, please confirm it so we can ship it.', 'codsure' )
		) . '</p>';
		echo '<p><a href="' . esc_url( $confirm ) . '" style="display:inline-block;padding:12px 20px;background:#16a34a;color:#fff;border-radius:6px;text-decoration:none;font-weight:bold;">' . esc_html__( 'Confirm my order', 'codsure' ) . '</a></p>';
		if ( $wa ) {
			echo '<p><a href="' . esc_url( $wa ) . '">' . esc_html__( 'Or confirm on WhatsApp', 'codsure' ) . '</a></p>';
		}
		do_action( 'woocommerce_email_order_details', $order, false, false, $this );
		do_action( 'woocommerce_email_footer', $this );
		return ob_get_clean();
	}

	public function get_content_plain() {
		$order = $this->object;
		$text  = $this->is_reminder
			? __( 'Your order is still waiting for your confirmation. It will be cancelled if it is not confirmed soon.', 'codsure' )
			: __( 'Thanks for your order. Because you chose cash on delivery, please confirm it so we can ship it.', 'codsure' );
		$text .= "\n\n" . __( 'Confirm my order:', 'codsure' ) . ' ' . $order->get_meta( '_codsure_confirm_url' ) . "\n";
		if ( $order->get_meta( '_codsure_whatsapp_url' ) ) {
			$text .= __( 'Or confirm on WhatsApp:', 'codsure' ) . ' ' . $order->get_meta( '_codsure_whatsapp_url' ) . "\n";
		}
		return $text;
	}
}
