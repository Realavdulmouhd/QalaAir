import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <p className="lede">The page or station you asked for does not exist in QalaAir&rsquo;s data.</p>
      <p><Link href="/stations">All stations</Link> · <Link href="/">Overview</Link></p>
    </>
  );
}
