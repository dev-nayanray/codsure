=== CODSure - COD order confirmation and fraud shield ===
Contributors: godevs
Tags: woocommerce, cash on delivery, cod, fraud, order confirmation
Requires at least: 6.4
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPLv2 or later

Hold cash-on-delivery orders until the buyer confirms, and score each order's risk from your store's own history.

== Description ==

* New COD orders wait as "Awaiting COD confirmation" with stock reserved.
* Buyers confirm with one tap from the thank-you page or email, or by WhatsApp to your number.
* Unconfirmed orders get a reminder, then cancel after 24 hours (you choose the times).
* Each order gets a risk score with plain reasons: refused before, fake-looking phone, junk address, repeat orders and more.
* Mark returned parcels as "COD refused" and future orders from that buyer score higher.
* Optionally hide COD at checkout for high-risk buyers.
* If the service can't be reached, orders go through as normal COD.

This plugin needs a CODSure account. Order data sent to the service: order number, total, currency, and the buyer's phone,
email, IP and address, which the service stores only as one-way hashes.

== Installation ==

1. Upload and activate the plugin.
2. Go to WooCommerce > CODSure and paste the service URL, API key and secret from your CODSure dashboard.

== Changelog ==

= 0.1.0 =
* First version.
