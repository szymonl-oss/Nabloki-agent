"use client";

// The last resort when even the page frame fails: no translations or styles can be relied on here.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="pl">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0a0a0b", color: "#f4f4f5", fontFamily: "system-ui, sans-serif", textAlign: "center", padding: 16 }}>
        <div>
          <p style={{ fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase", color: "#a1a1aa" }}>Nabloki</p>
          <h1 style={{ fontSize: 32, margin: "12px 0" }}>Coś poszło nie tak · Something went wrong</h1>
          <p style={{ color: "#a1a1aa" }}>Spróbuj ponownie za chwilę. · Please try again in a moment.</p>
          <button type="button" onClick={reset} style={{ marginTop: 20, padding: "12px 20px", borderRadius: 999, border: 0, background: "#f4f4f5", color: "#0a0a0b", fontSize: 15, cursor: "pointer" }}>
            Spróbuj ponownie · Try again
          </button>
        </div>
      </body>
    </html>
  );
}
