<?php
/**
 * Request signing shared with the CODSure service.
 * signature = hex( HMAC-SHA256( secret, "{timestamp}.{nonce}.{METHOD}.{path}.{body}" ) )
 */

defined( 'ABSPATH' ) || exit;

class CODSure_Signer {
	const MAX_SKEW = 300;

	public static function sign( $secret, $ts, $nonce, $method, $path, $body ) {
		return hash_hmac( 'sha256', $ts . '.' . $nonce . '.' . strtoupper( $method ) . '.' . $path . '.' . $body, $secret );
	}

	public static function nonce() {
		return bin2hex( random_bytes( 16 ) );
	}

	/**
	 * Check an incoming signed request. Returns true or an error code string.
	 *
	 * @param callable|null $remember_nonce Returns false when the nonce was already used.
	 */
	public static function verify( $secret, $ts, $nonce, $sig, $method, $path, $body, $now = null, $remember_nonce = null ) {
		$now = null === $now ? time() : $now;
		if ( '' === (string) $secret ) {
			return 'not_configured';
		}
		if ( ! ctype_digit( (string) $ts ) || abs( $now - (int) $ts ) > self::MAX_SKEW ) {
			return 'stale_timestamp';
		}
		if ( ! preg_match( '/^[A-Za-z0-9_-]{8,64}$/', (string) $nonce ) ) {
			return 'bad_nonce';
		}
		if ( ! hash_equals( self::sign( $secret, $ts, $nonce, $method, $path, $body ), (string) $sig ) ) {
			return 'bad_signature';
		}
		if ( $remember_nonce && ! call_user_func( $remember_nonce, $nonce ) ) {
			return 'replayed_request';
		}
		return true;
	}
}
