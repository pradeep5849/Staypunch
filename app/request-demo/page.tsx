import { publicMetadata, PublicPage } from "../_public/page-content";

export const dynamic = "force-dynamic";
const slug = "request-demo";
export const metadata = publicMetadata(slug);

export default function Page() {
  return <PublicPage slug={slug} />;
}
