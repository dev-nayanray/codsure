<?php
/**
 * Settings page: WooCommerce > CODSure.
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Settings {
	const OPTION = 'codsure_settings';

	public static function defaults() {
		return array(
			'api_url'       => 'https://codsure.top',
			'api_key'       => '',
			'api_secret'    => '',
			'hide_cod'      => 'no',
			'high_risk'     => 'hold',
			'send_emails'   => 'yes',
		);
	}

	public static function get() {
		$saved = get_option( self::OPTION, array() );
		return array_merge( self::defaults(), is_array( $saved ) ? $saved : array() );
	}

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ), 60 );
		add_action( 'admin_init', array( __CLASS__, 'register' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( CODSURE_FILE ), array( __CLASS__, 'action_links' ) );
	}

	public static function action_links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'admin.php?page=codsure' ) ) . '">' . esc_html__( 'Settings', 'codsure' ) . '</a>' );
		return $links;
	}

	public static function menu() {
		add_submenu_page( 'woocommerce', 'CODSure', 'CODSure', 'manage_woocommerce', 'codsure', array( __CLASS__, 'render' ) );
	}

	public static function register() {
		register_setting(
			'codsure',
			self::OPTION,
			array(
				'type'              => 'array',
				'sanitize_callback' => array( __CLASS__, 'sanitize' ),
			)
		);
	}

	public static function sanitize( $input ) {
		$cur = self::get();
		$out = self::defaults();
		$in  = is_array( $input ) ? $input : array();

		$out['api_url'] = isset( $in['api_url'] ) ? esc_url_raw( trim( $in['api_url'] ), array( 'https', 'http' ) ) : '';
		$out['api_key'] = isset( $in['api_key'] ) ? sanitize_text_field( $in['api_key'] ) : '';
		// Keep the stored secret when the field is left blank.
		$secret            = isset( $in['api_secret'] ) ? trim( (string) $in['api_secret'] ) : '';
		$out['api_secret'] = '' === $secret ? $cur['api_secret'] : sanitize_text_field( $secret );
		$out['hide_cod']   = ! empty( $in['hide_cod'] ) ? 'yes' : 'no';
		$out['high_risk']  = isset( $in['high_risk'] ) && 'cancel' === $in['high_risk'] ? 'cancel' : 'hold';
		$out['send_emails'] = ! empty( $in['send_emails'] ) ? 'yes' : 'no';
		return $out;
	}

	public static function render() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		$s      = self::get();
		$client = new CODSure_Client( $s['api_url'], $s['api_key'], $s['api_secret'] );
		$store  = $client->is_configured() ? $client->store() : null;
		$name   = self::OPTION;
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'CODSure: COD confirmation and fraud shield', 'codsure' ); ?></h1>
			<?php if ( is_wp_error( $store ) ) : ?>
				<div class="notice notice-error inline"><p>
					<?php
					/* translators: %s: error code */
					printf( esc_html__( 'Could not connect to CODSure: %s', 'codsure' ), esc_html( $store->get_error_message() ) );
					?>
				</p></div>
			<?php elseif ( is_array( $store ) ) : ?>
				<div class="notice notice-success inline"><p>
					<?php
					/* translators: 1: store name, 2: plan name */
					printf( esc_html__( 'Connected as %1$s on the %2$s plan.', 'codsure' ), '<strong>' . esc_html( $store['name'] ) . '</strong>', esc_html( $store['plan_name'] ) );
					?>
				</p></div>
			<?php endif; ?>
			<form method="post" action="options.php">
				<?php settings_fields( 'codsure' ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="codsure_api_url"><?php esc_html_e( 'Service URL', 'codsure' ); ?></label></th>
						<td><input id="codsure_api_url" class="regular-text" type="url" name="<?php echo esc_attr( $name ); ?>[api_url]" value="<?php echo esc_attr( $s['api_url'] ); ?>" placeholder="https://"></td>
					</tr>
					<tr>
						<th scope="row"><label for="codsure_api_key"><?php esc_html_e( 'API key', 'codsure' ); ?></label></th>
						<td><input id="codsure_api_key" class="regular-text code" type="text" name="<?php echo esc_attr( $name ); ?>[api_key]" value="<?php echo esc_attr( $s['api_key'] ); ?>" autocomplete="off"></td>
					</tr>
					<tr>
						<th scope="row"><label for="codsure_api_secret"><?php esc_html_e( 'API secret', 'codsure' ); ?></label></th>
						<td>
							<input id="codsure_api_secret" class="regular-text code" type="password" name="<?php echo esc_attr( $name ); ?>[api_secret]" value="" autocomplete="new-password" placeholder="<?php echo $s['api_secret'] ? esc_attr__( 'Saved. Leave blank to keep it.', 'codsure' ) : ''; ?>">
							<p class="description"><?php esc_html_e( 'Both come from your CODSure dashboard.', 'codsure' ); ?></p>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'High-risk orders', 'codsure' ); ?></th>
						<td>
							<label><input type="radio" name="<?php echo esc_attr( $name ); ?>[high_risk]" value="hold" <?php checked( $s['high_risk'], 'hold' ); ?>> <?php esc_html_e( 'Hold for my review', 'codsure' ); ?></label><br>
							<label><input type="radio" name="<?php echo esc_attr( $name ); ?>[high_risk]" value="cancel" <?php checked( $s['high_risk'], 'cancel' ); ?>> <?php esc_html_e( 'Cancel automatically when the service says block', 'codsure' ); ?></label>
						</td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Checkout', 'codsure' ); ?></th>
						<td><label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[hide_cod]" value="1" <?php checked( $s['hide_cod'], 'yes' ); ?>> <?php esc_html_e( 'Hide cash on delivery for blocklisted and very high-risk buyers', 'codsure' ); ?></label></td>
					</tr>
					<tr>
						<th scope="row"><?php esc_html_e( 'Emails', 'codsure' ); ?></th>
						<td><label><input type="checkbox" name="<?php echo esc_attr( $name ); ?>[send_emails]" value="1" <?php checked( $s['send_emails'], 'yes' ); ?>> <?php esc_html_e( 'Email the buyer a confirmation link and one reminder', 'codsure' ); ?></label></td>
					</tr>
				</table>
				<?php submit_button(); ?>
			</form>
		</div>
		<?php
	}
}
