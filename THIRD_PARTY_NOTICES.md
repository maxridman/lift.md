# Third-party notices

Code and assets from these projects ship in, or are adapted into, the lift.md Operations platform. npm dependencies keep their own licence files in `node_modules`; this file lists the ones whose source or assets we copy or vendor.

| Project | Version | Licence | Where | Notice |
|---|---|---|---|---|
| TailAdmin free Next.js admin dashboard | 2.5.2 | MIT | adapted into `src/ui/primitives` and `src/ui/layout` (files say so in their header) | [src/ui/LICENSE-tailadmin](src/ui/LICENSE-tailadmin) |
| Inter (via `@fontsource-variable/inter`) | variable | SIL Open Font License 1.1 | self-hosted font | `node_modules/@fontsource-variable/inter/LICENSE` |
| Space Grotesk (via `@fontsource/space-grotesk`) | 5.3.1, weight 700 | SIL Open Font License 1.1 | self-hosted heading font | `node_modules/@fontsource/space-grotesk/LICENSE` |
| Lucide icons (`lucide-react`) | see package.json | ISC | icons | `node_modules/lucide-react/LICENSE` |
| pino | 10.4.0 | MIT | JSON logger (`src/platform/logger`) | `node_modules/pino/LICENSE` |
| pg-boss | 12.41.0 | MIT | job queues in Postgres (`src/platform/jobs`, worker) | `node_modules/pg-boss/LICENSE` |
| Nodemailer | 10.6.6 | MIT-0 | SMTP adapter (`src/integrations/smtp`) | `node_modules/nodemailer/LICENSE` |
| Better Auth | 1.7.30 | MIT | authentication (`src/modules/identity/auth`) | `node_modules/better-auth/LICENSE.md` |
| PDF.js (`pdfjs-dist`) | 6.5.438 | Apache-2.0 | PDF viewer in `PdfFrame`; its worker is copied to `public/pdf/` at build ([ADR-078](docs/DECISIONS.md#adr-078)) | `node_modules/pdfjs-dist/LICENSE` |
| Base UI (`@base-ui/react`) | see package.json | MIT | headless primitives under TailAdmin's components | `node_modules/@base-ui/react/LICENSE` |
