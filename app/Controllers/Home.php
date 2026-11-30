<?php
namespace App\Controllers;

use CodeIgniter\Controller;

/**
 * Serves the two front ends ("dual domain"):
 *  - the guest website at "/"
 *  - the staff portal at "/staff", or at "/" on a host that starts with "staff."
 *    (e.g. staff.localhost, staff.tuluyaninn.ph)
 */
class Home extends Controller
{
    public function index()
    {
        $host = strtolower($this->request->getServer('HTTP_HOST') ?? '');
        return str_starts_with($host, 'staff.') ? $this->staff() : $this->page('guest');
    }

    public function staff()
    {
        return $this->page('staff');
    }

    /** Renders a view with the same security headers for both pages. */
    private function page(string $view)
    {
        $base = $this->basePath();
        return $this->response
            ->setHeader('X-Content-Type-Options', 'nosniff')
            ->setHeader('X-Frame-Options', 'DENY')
            ->setHeader('Referrer-Policy', 'no-referrer')
            ->setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'")
            ->setBody(view($view, ['base' => $base, 'staffUrl' => $base . '/staff']));
    }

    /**
     * The folder the app is served from: "" under `php spark serve`,
     * e.g. "/tuluyan-inn/public" under Apache. Taken from SCRIPT_NAME (not
     * base_url()) so the asset URLs work at "/", "/staff" and "/staff/" on any host.
     */
    private function basePath(): string
    {
        $dir = str_replace('\\', '/', dirname((string)($this->request->getServer('SCRIPT_NAME') ?? '')));
        $dir = rtrim($dir, '/');
        return $dir === '.' ? '' : $dir;
    }
}
