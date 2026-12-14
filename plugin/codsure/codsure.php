<?php
/**
 * Plugin Name:       CODSure – COD Order Confirmation & Fraud Shield
 * Description:       Asks cash on delivery buyers to confirm their order (one tap, or a free WhatsApp message they send) and scores every COD order for fraud risk before you ship.
 * Version:           0.1.0
 * Requires at least: 6.4
 * Requires PHP:      7.4
 * Author:            godevs
 * License:           GPL-2.0-or-later
 * Text Domain:       codsure
 * WC requires at least: 8.2
 * WC tested up to:   10.4
 *
 * CODSure is a working name.
 */

defined( 'ABSPATH' ) || exit;

define( 'CODSURE_VERSION', '0.1.0' );
define( 'CODSURE_FILE', __FILE__ );
define( 'CODSURE_DIR', plugin_dir_path( __FILE__ ) );

require_once CODSURE_DIR . 'includes/class-codsure-signer.php';
require_once CODSURE_DIR . 'includes/class-codsure-client.php';
require_once CODSURE_DIR . 'includes/class-codsure-settings.php';
require_once CODSURE_DIR . 'includes/class-codsure-orders.php';
require_once CODSURE_DIR . 'includes/class-codsure-callback.php';
require_once CODSURE_DIR . 'includes/class-codsure-checkout.php';
require_once CODSURE_DIR . 'includes/class-codsure-admin.php';

// Declare compatibility with High-Performance Order Storage and the block checkout.
add_action(
	'before_woocommerce_init',
	static function () {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', __FILE__, true );
		}
	}
);

add_action(
	'plugins_loaded',
	static function () {
		if ( ! class_exists( 'WooCommerce' ) ) {
			add_action(
				'admin_notices',
				static function () {
					echo '<div class="notice notice-error"><p>' . esc_html__( 'CODSure needs WooCommerce to be installed and active.', 'codsure' ) . '</p></div>';
				}
			);
			return;
		}
		CODSure_Settings::init();
		CODSure_Orders::init();
		CODSure_Callback::init();
		CODSure_Checkout::init();
		CODSure_Admin::init();
	}
);

register_activation_hook(
	__FILE__,
	static function () {
		if ( ! wp_next_scheduled( 'codsure_poll' ) ) {
			wp_schedule_event( time() + 600, 'hourly', 'codsure_poll' );
		}
	}
);

register_deactivation_hook(
	__FILE__,
	static function () {
		wp_clear_scheduled_hook( 'codsure_poll' );
	}
);
