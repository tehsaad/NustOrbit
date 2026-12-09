/** Re-mounts on every navigation, so each page fades in and its sections rise in sequence. */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="orbit-page">{children}</div>;
}
