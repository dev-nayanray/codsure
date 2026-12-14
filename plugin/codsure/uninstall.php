<?php
// Remove settings when the plugin is deleted. Order notes and meta stay with the orders.
defined( 'WP_UNINSTALL_PLUGIN' ) || exit;
delete_option( 'codsure_settings' );
wp_clear_scheduled_hook( 'codsure_poll' );
