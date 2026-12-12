import { Link } from 'react-router-dom';
import { AppNav } from '../components/ui.jsx';

export default function NotFound() {
  return (
    <>
      <AppNav />
      <main className="mx-auto grid min-h-[60vh] max-w-xl place-items-center px-4 text-center">
        <div>
          <div className="font-mono text-sm text-ink/45">404</div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Page not found</h1>
          <Link to="/" className="mt-6 inline-block rounded-full bg-ink px-5 py-2.5 font-semibold text-white">Back to home</Link>
        </div>
      </main>
    </>
  );
}
