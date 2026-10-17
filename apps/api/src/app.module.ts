import { Controller, Get, Module } from '@nestjs/common';

// Infrastructure smoke endpoint only; not a database readiness probe.
@Controller()
class StatusController {
  @Get('health')
  getHealth(): { status: string; service: string } {
    return { status: 'ok', service: 'vega-api' };
  }
}

@Module({ controllers: [StatusController] })
export class AppModule {}
