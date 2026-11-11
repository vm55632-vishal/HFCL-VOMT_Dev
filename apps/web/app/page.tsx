import { redirect } from 'next/navigation';

/** The root URL has no page of its own: everyone starts at the sign-in page. */
export default function Home() {
  redirect('/sign-in');
}
