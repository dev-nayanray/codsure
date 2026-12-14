<?php
use PHPUnit\Framework\TestCase;

/**
 * Runs the plugin against a real local CODSure service (wrangler dev) and a stand-in store server.
 * Needs CODSURE_API_URL and CODSURE_SITE_URL; skipped otherwise. See tests/run-e2e.sh.
 */
class ServiceRoundTripTest extends TestCase {
	private static $api;
	private static $site;

	public static function setUpBeforeClass(): void {
		self::$api  = getenv( 'CODSURE_API_URL' );
		self::$site = getenv( 'CODSURE_SITE_URL' );
	}

	protected function setUp(): void {
		if ( ! self::$api ) {
			$this->markTestSkipped( 'CODSURE_API_URL not set' );
		}
	}

	private static function http( $method, $url, $body = null, array $headers = array() ) {
		$ch = curl_init( $url );
		$h  = array( 'Content-Type: application/json' );
		foreach ( $headers as $k => $v ) { $h[] = "$k: $v"; }
		curl_setopt_array( $ch, array( CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $h, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_NOPROXY => '127.0.0.1,localhost' ) );
		if ( null !== $body ) { curl_setopt( $ch, CURLOPT_POSTFIELDS, is_string( $body ) ? $body : json_encode( $body ) ); }
		$raw  = curl_exec( $ch );
		$code = curl_getinfo( $ch, CURLINFO_RESPONSE_CODE );
		$hs   = curl_getinfo( $ch, CURLINFO_HEADER_SIZE );
		curl_close( $ch );
		return array( $code, substr( $raw, 0, $hs ), substr( $raw, $hs ) );
	}

	private static function order( $id, $phone ) {
		$o = new WC_Order( array(
			'id' => $id, 'total' => '1450.00', 'currency' => 'BDT', 'ip' => '103.7.7.' . ( $id % 200 ),
			'billing'  => array( 'phone' => $phone, 'email' => "buyer$id@example.com", 'address_1' => 'House 7, Road 3, Mirpur 10', 'city' => 'Dhaka', 'country' => 'BD' ),
			'shipping' => array(),
		) );
		$o->save();
		return $o;
	}

	public function test_full_round_trip() {
		cs_reset();
		// 1. Merchant signs up in the dashboard and pastes the keys into the plugin.
		list( $code, $headers, $body ) = self::http( 'POST', self::$api . '/api/signup', array(
			'name' => 'Round Trip Shop', 'email' => 'rt' . bin2hex( random_bytes( 4 ) ) . '@example.com', 'password' => 'correct horse battery', 'site_url' => self::$site,
		) );
		$this->assertSame( 201, $code, $body );
		$cred = json_decode( $body, true );
		preg_match( '/cs_session=([^;]+)/', $headers, $m );
		self::http( 'PUT', self::$api . '/api/settings', array( 'whatsapp_number' => '8801811000111' ), array( 'Cookie' => 'cs_session=' . $m[1] ) );
		update_option( 'codsure_settings', array( 'api_url' => self::$api, 'api_key' => $cred['api_key'], 'api_secret' => $cred['api_secret'], 'send_emails' => 'no' ) );

		$store = CODSure_Client::from_settings()->store();
		$this->assertIsArray( $store );
		$this->assertSame( 'Round Trip Shop', $store['name'] );

		// 2. A COD order is placed: WooCommerce asks us for its status.
		$o = self::order( 101, '01712849375' );
		$status = CODSure_Orders::hold_cod_order( 'processing', $o );
		$this->assertSame( 'cod-pending', $status );
		$o->update_status( $status );
		$this->assertMatchesRegularExpression( '#/c/[A-Z0-9]{8}\.[0-9a-f]{24}$#', $o->get_meta( '_codsure_confirm_url' ) );
		$this->assertStringStartsWith( 'https://wa.me/8801811000111?text=', $o->get_meta( '_codsure_whatsapp_url' ) );
		$this->assertSame( 'low', $o->get_meta( '_codsure_level' ) );

		// 3. Buyer taps "Confirm" -> service calls the store back -> order moves to Processing.
		list( $code ) = self::http( 'POST', $o->get_meta( '_codsure_confirm_url' ) . '/confirm' );
		$this->assertSame( 303, $code );
		$after = wc_get_order( 101 );
		$this->assertSame( 'processing', $after->get_status() );
		$this->assertStringContainsString( 'confirmed with the confirmation link', end( $after->data['notes'] ) );

		// 4. Parcel later refused at the door; staff marks it in WooCommerce -> service learns it.
		$after->update_status( 'cod-refused' );

		// 5. Next order from the same phone is scored higher because of that refusal.
		$o2 = self::order( 102, '+8801712849375' );
		$this->assertSame( 'cod-pending', CODSure_Orders::hold_cod_order( 'processing', $o2 ) );
		$reasons = $o2->get_meta( '_codsure_reasons' );
		$this->assertContains( 'refused_before:1', $reasons );
		$this->assertGreaterThanOrEqual( 25, (int) $o2->get_meta( '_codsure_score' ) );

		// 6. Buyer cancels order 2 from the link.
		$o2->update_status( 'cod-pending' );
		self::http( 'POST', $o2->get_meta( '_codsure_confirm_url' ) . '/cancel' );
		$this->assertSame( 'cancelled', wc_get_order( 102 )->get_status() );

		// 7. Forged callbacks are refused by the store.
		list( $code, , $body ) = self::http( 'POST', self::$site . '/wp-json/codsure/v1/callback', '{"event":"confirmed","wc_order_id":"102","code":"X"}', array(
			'X-CODSure-Timestamp' => (string) time(), 'X-CODSure-Nonce' => 'abcdefgh1234', 'X-CODSure-Signature' => str_repeat( '0', 64 ),
		) );
		$this->assertSame( 401, $code, $body );
		$this->assertSame( 'cancelled', wc_get_order( 102 )->get_status() );
	}
}
