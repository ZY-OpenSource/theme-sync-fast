# Release checks

- Run the tests locally and review the CI matrix.
- Verify a clean install from the packed tarball and inspect its contents.
- Scan for credentials and store-specific data. Keep real theme downloads outside this repository.
- Verify draft readback with a disposable test theme before using writes in a shared environment.
- Review gateway compatibility and package metadata before each release.
- Publish the exact inspected archive to the official npm registry. Never commit registry credentials.
