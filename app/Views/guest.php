<?php
/** @var string $base  folder the app is served from ("" or e.g. "/tuluyan-inn/public") */
/** @var string $staffUrl  URL of the staff portal */
$b = esc($base);
?>
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:,">
<title>Tuluyan Inn – Rooms &amp; Reservations</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Fira+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<!-- Asset URLs start from the app folder ($base) so they work at /, /staff and /staff/. No inline scripts: the CSP only allows self + cdnjs + jsdelivr. -->
<!-- Stylesheets, loaded in this order (later files rely on the earlier ones). -->
<link rel="stylesheet" href="<?= $b ?>/assets/css/base.css?v=<?= @filemtime(FCPATH . 'assets/css/base.css') ?>">
<link rel="stylesheet" href="<?= $b ?>/assets/css/layout.css?v=<?= @filemtime(FCPATH . 'assets/css/layout.css') ?>">
<link rel="stylesheet" href="<?= $b ?>/assets/css/elements.css?v=<?= @filemtime(FCPATH . 'assets/css/elements.css') ?>">
<link rel="stylesheet" href="<?= $b ?>/assets/css/staff.css?v=<?= @filemtime(FCPATH . 'assets/css/staff.css') ?>">
<link rel="stylesheet" href="<?= $b ?>/assets/css/login.css?v=<?= @filemtime(FCPATH . 'assets/css/login.css') ?>">
<link rel="stylesheet" href="<?= $b ?>/assets/css/guest.css?v=<?= @filemtime(FCPATH . 'assets/css/guest.css') ?>">
<link rel="stylesheet" href="<?= $b ?>/assets/css/responsive.css?v=<?= @filemtime(FCPATH . 'assets/css/responsive.css') ?>">
</head>
<body>
<!-- data-base / data-staff tell the scripts where the app and the staff portal live. -->
<div id="root" data-base="<?= $b ?>" data-staff="<?= esc($staffUrl) ?>"></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/htm@3.1.1/dist/htm.umd.js"></script>
<script type="module" src="<?= $b ?>/assets/js/guest.js"></script>
</body>
</html>
