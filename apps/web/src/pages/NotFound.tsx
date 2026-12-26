import { Link } from "react-router-dom";
import { Icon } from "../ui/Icon.js";

export function NotFound() {
  return <main className="mx-auto flex min-h-[50vh] max-w-2xl flex-col items-center justify-center px-8 py-16 text-center">
    <span className="text-moss"><Icon name="bowled" size={56} /></span>
    <h1 className="mt-5 text-[30px] leading-tight">Match not found</h1>
    <p className="mt-4">Check the match link.</p>
    <Link className="k-btn k-primary mt-6" to="/">Back to the match</Link>
  </main>;
}
