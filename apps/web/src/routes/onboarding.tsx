import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function Onboarding() {
  return (
    <section className="mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>Create your organisation</CardTitle>
        </CardHeader>
        <CardContent>
          Organisation setup is not built yet. Organisations will be created on the server so that
          ownership and access are never decided by the browser.
        </CardContent>
      </Card>
    </section>
  );
}
