<?php
// Router for `php -S`: plays the store's /wp-json/codsure/v1/callback endpoint.
require __DIR__ . '/wp-shim.php';
$path = parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH );
header( 'Content-Type: application/json' );
if ( '/wp-json/codsure/v1/callback' === $path && 'POST' === $_SERVER['REQUEST_METHOD'] ) {
	$res = CODSure_Callback::handle( new WP_REST_Request( file_get_contents( 'php://input' ), getallheaders() ) );
	http_response_code( $res->get_status() );
	echo json_encode( $res->get_data() );
	return true;
}
http_response_code( 404 );
echo '{"error":"not_found"}';
return true;
