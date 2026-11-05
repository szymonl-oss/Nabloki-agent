import { setRequestLocale } from "next-intl/server";
import { Nav } from "@/components/sections/Nav";
import { Hero } from "@/components/sections/Hero";
import { Integrations } from "@/components/sections/Integrations";
import { VsDashboard } from "@/components/sections/VsDashboard";
import { HowItWorks } from "@/components/sections/HowItWorks";
import { Features } from "@/components/sections/Features";
import { EmailDemo } from "@/components/sections/EmailDemo";
import { TrustStrip } from "@/components/sections/TrustStrip";
import { Faq } from "@/components/sections/Faq";
import { Cta } from "@/components/sections/Cta";
import { Footer } from "@/components/sections/Footer";
import { Audiences } from "@/components/sections/Audiences";
import { openSignupEnabled } from "@/lib/auth";

export default async function Home({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale);
  // With open sign-up the calls to action lead to registration; otherwise to the waitlist.
  const openSignup = await openSignupEnabled();

  return (
    <>
      <Nav openSignup={openSignup} />
      <main>
        <Hero openSignup={openSignup} />
        <TrustStrip />
        <Integrations />
        <Audiences openSignup={openSignup} />
        <VsDashboard />
        <HowItWorks />
        <Features />
        <EmailDemo />
        <Faq />
        <Cta openSignup={openSignup} />
      </main>
      <Footer />
    </>
  );
}
