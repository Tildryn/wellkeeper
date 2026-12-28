const pad = (n: number) => String(n).padStart(2, "0");

// When a line of chat was said, in the DM's own time zone. `at` is in Unix
// seconds.
function LineTime({ at }: { at: number }) {
  const when = new Date(at * 1000);
  return (
    <time className="chat-panel__time" dateTime={when.toISOString()} title={when.toLocaleString()}>
      {pad(when.getHours())}:{pad(when.getMinutes())}
    </time>
  );
}

export default LineTime;
