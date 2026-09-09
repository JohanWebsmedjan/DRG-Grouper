<?php

namespace Tests\Feature;

use Tests\TestCase;

class DrgPageTest extends TestCase
{
    public function test_home_renders_the_built_frontend(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertSee('DRG · Importverktyg')
            ->assertSee('id="root"', false)
            ->assertSee('/build/assets/', false)
            ->assertDontSee('resources/js/app.tsx', false);
    }

    public function test_health_endpoint_does_not_need_a_database(): void
    {
        $this->get('/up')->assertOk();
    }

    public function test_unknown_routes_and_upload_requests_are_not_exposed(): void
    {
        $this->get('/unknown-route')->assertNotFound();
        $this->post('/')->assertStatus(405);
        $this->get('/storage/example.xlsx')->assertNotFound();
        $this->put('/storage/example.xlsx')->assertNotFound();
    }
}
