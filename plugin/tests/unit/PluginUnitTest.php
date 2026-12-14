<?php
use PHPUnit\Framework\TestCase;

class PluginUnitTest extends TestCase {
	protected function setUp(): void {
		putenv( 'CODSURE_STATE=' . sys_get_temp_dir() . '/codsure-unit.json' );
		cs_reset();
	}

	public function test_signature_matches_the_service_format() {
		// Same vector computed with HMAC-SHA256 in Node.
		$this->assertSame(
			'b130ad8a5c3703e3a66d9423532ece3fb2c81c9734cd04621c5fb47f515de76f',
			CODSure_Signer::sign( 'css_testsecret', '1765700000', 'abcdef1234567890', 'post', '/v1/orders', '{"a":1}' )
		);
	}

	public function test_verify_rejects_stale_bad_and_replayed() {
		$now = 1765700000;
		$sig = CODSure_Signer::sign( 's', (string) $now, 'nonce12345', 'POST', '/codsure/v1/callback', '{}' );
		$this->assertTrue( CODSure_Signer::verify( 's', (string) $now, 'nonce12345', $sig, 'POST', '/codsure/v1/callback', '{}', $now ) );
		$this->assertSame( 'stale_timestamp', CODSure_Signer::verify( 's', (string) ( $now - 3600 ), 'nonce12345', $sig, 'POST', '/codsure/v1/callback', '{}', $now ) );
		$this->assertSame( 'bad_signature', CODSure_Signer::verify( 's', (string) $now, 'nonce12345', $sig, 'POST', '/codsure/v1/callback', '{"x":1}', $now ) );
		$this->assertSame( 'not_configured', CODSure_Signer::verify( '', (string) $now, 'nonce12345', $sig, 'POST', '/', '{}', $now ) );
		$seen = array( 'CODSure_Callback', 'remember_nonce' );
		$this->assertTrue( CODSure_Signer::verify( 's', (string) $now, 'nonce12345', $sig, 'POST', '/codsure/v1/callback', '{}', $now, $seen ) );
		$this->assertSame( 'replayed_request', CODSure_Signer::verify( 's', (string) $now, 'nonce12345', $sig, 'POST', '/codsure/v1/callback', '{}', $now, $seen ) );
	}

	public function test_status_mapping() {
		$this->assertSame( 'confirmed', CODSure_Orders::remote_status_for( 'cod-pending', 'processing' ) );
		$this->assertSame( 'cancelled', CODSure_Orders::remote_status_for( 'cod-pending', 'cancelled' ) );
		$this->assertSame( 'delivered', CODSure_Orders::remote_status_for( 'processing', 'completed' ) );
		$this->assertSame( 'refused', CODSure_Orders::remote_status_for( 'processing', 'cod-refused' ) );
		$this->assertNull( CODSure_Orders::remote_status_for( 'processing', 'cancelled' ) );
	}

	public function test_remote_event_never_overrides_staff() {
		$o = new WC_Order( array( 'id' => 5, 'status' => 'processing' ) );
		$this->assertFalse( CODSure_Orders::apply_remote_event( $o, 'cancelled' ) );
		$this->assertSame( 'processing', $o->get_status() );
		$p = new WC_Order( array( 'id' => 6, 'status' => 'cod-pending' ) );
		$this->assertTrue( CODSure_Orders::apply_remote_event( $p, 'expired' ) );
		$this->assertSame( 'cancelled', $p->get_status() );
	}

	public function test_fails_open_when_service_unreachable() {
		update_option( 'codsure_settings', array( 'api_url' => 'http://127.0.0.1:9', 'api_key' => 'k', 'api_secret' => 's' ) );
		$o = new WC_Order( array( 'id' => 7, 'total' => '500', 'billing' => array( 'phone' => '01712849375' ) ) );
		$this->assertSame( 'processing', CODSure_Orders::hold_cod_order( 'processing', $o ) );
		$this->assertStringContainsString( 'could not check', $o->data['notes'][0] );
	}

	public function test_reason_labels_are_readable() {
		$this->assertSame( 'Refused 2 earlier parcels', CODSure_Admin::reason_label( 'refused_before:2' ) );
		$this->assertSame( 'Phone is on your blocklist', CODSure_Admin::reason_label( 'blocklisted_phone' ) );
	}
}
