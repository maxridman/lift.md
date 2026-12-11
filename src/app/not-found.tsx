// Fallback for paths outside a locale (the proxy normally adds one).
export default function GlobalNotFound() {
  return (
    <html lang="ro">
      <body>
        <main>
          <h1>404</h1>
        </main>
      </body>
    </html>
  );
}
