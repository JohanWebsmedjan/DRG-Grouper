# Project instructions

- The app version is maintained in `package.json`; the footer imports that value.
- Following the user's request, increment the patch version once for each completed batch of changes: 1.0.1, 1.0.2, 1.0.3, and so on. Do not increment again for fixes within the same batch. Change major or minor versions only when requested.
- Commit and push completed changes to the GitHub repository as requested by the user.
- Do not start local web servers. Validate through builds and tests that do not listen on a port.
