<?php
namespace Config;

use CodeIgniter\Config\BaseConfig;
use CodeIgniter\Router\RouteCollection;

/** @var RouteCollection $routes */
// Guest website at "/" (or the staff portal when the host starts with "staff.", see Home::index).
$routes->get('/', 'Home::index');
// Staff portal; "staff/" with a trailing slash reaches it too (the router trims the slash).
$routes->get('staff', 'Home::staff');
$routes->get('api', 'ApiController::handle');
$routes->add('api/(:any)', 'ApiController::handle');
