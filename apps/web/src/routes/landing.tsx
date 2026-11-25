import { ArrowRight, Boxes, Globe2, Plane } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@orbit/shared";

const features = [
  {
    icon: Globe2,
    title: "One connected workspace",
    description: "Your business identity, settings, and applications together in one place.",
  },
  {
    icon: Plane,
    title: "Built for real work",
    description: "Start with ORBIT Travel and bring your customer journey into focus.",
  },
  {
    icon: Boxes,
    title: "Room to grow",
    description: "Add purpose-built business applications as your needs change.",
  },
];

export default function Landing() {
  return (
    <>
      <section className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-14 sm:px-8 lg:grid-cols-2 lg:py-24">
        <div>
          <span className="inline-flex rounded-full border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-medium tracking-wide text-violet-800">
            ONE WORLD. EVERY BUSINESS.
          </span>
          <h1 className="mt-8 text-5xl font-semibold leading-[1.12] tracking-[-2px] sm:text-6xl">
            One world.
            <br />
            <span className="text-[#8562c2]">Every business.</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-slate-600">
            Less complexity. More possibility. Run your business with connected applications built
            around the way you work.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to={ROUTES.onboarding}>
                Create your workspace <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link to={ROUTES.travel}>Explore ORBIT Travel</Link>
            </Button>
          </div>
          <p className="mt-5 text-xs text-slate-500">Start with Travel. Grow in any direction.</p>
        </div>

        <div className="relative mx-auto w-full max-w-xl rounded-2xl border border-violet-200 bg-[#ede7f7] p-4 sm:p-6 lg:-rotate-2">
          <div className="rounded-xl border border-white bg-white p-5 shadow-xl shadow-violet-900/5 sm:p-7">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="relative grid size-8 place-items-center rounded-full border-2 border-ink">
                  <span className="size-3.5 rounded-full border border-ink" />
                  <span className="absolute -right-1 top-0 size-2.5 rounded-full bg-[#b8a4ff]" />
                </span>
                <span className="text-xl font-semibold tracking-[.15em]">ORBIT</span>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
                <span className="size-1.5 rounded-full bg-emerald-600" /> Your workspace
              </span>
            </div>
            <h2 className="mt-9 text-2xl font-semibold">Your next chapter, in view.</h2>
            <p className="mt-2 text-sm text-slate-500">A focused workspace for your business.</p>
            <div className="relative mt-6 flex min-h-44 items-center justify-between overflow-hidden rounded-xl border border-[#dfd7f1] bg-[#efebf8] p-5">
              <div className="relative z-10 max-w-[75%]">
                <p className="text-xs font-semibold tracking-[.12em] text-[#7254aa]">
                  LESS ADMIN. MORE ADVENTURE.
                </p>
                <p className="mt-2 text-lg font-semibold text-[#302348]">
                  Great journeys start with a little clarity.
                </p>
                <span className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-[#6d48aa]">
                  Discover ORBIT Travel <ArrowRight className="size-4" aria-hidden />
                </span>
              </div>
              <div className="absolute -right-9 -top-8 size-48 rounded-full border border-[#dcd1ef] sm:right-4">
                <div className="absolute inset-6 rounded-full border border-[#d7c9ee]" />
                <div className="absolute inset-12 rounded-full border border-[#d7c9ee]" />
                <span className="absolute right-9 top-[4.25rem] grid size-16 -rotate-12 place-items-center rounded-2xl border border-white bg-[#dfd4f0] shadow-lg shadow-violet-900/5">
                  <Plane className="size-8 text-[#8665b9]" aria-hidden />
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-5 px-5 pb-16 sm:px-8 md:grid-cols-3 md:pb-20">
        {features.map(({ icon: Icon, title, description }) => (
          <Card key={title} className="rounded-xl border-[#e6e8ef] p-6">
            <CardContent className="p-0 text-foreground">
              <Icon className="mb-5 size-7 text-violet" aria-hidden />
              <h2 className="text-lg font-semibold">{title}</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">{description}</p>
            </CardContent>
          </Card>
        ))}
      </section>
    </>
  );
}
