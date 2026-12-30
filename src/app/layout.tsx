import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SentinelSwarm · Reliability Operations — sridharvanka.me',
  description:
    'Explore how signals become incidents: canary analysis, evidence-backed investigations, human approval, and verified recovery. Includes a real checkout bug-triage and patch lab.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#07090d] text-slate-100 antialiased selection:bg-cyan-500/30 selection:text-cyan-100">
        {children}
      </body>
    </html>
  );
}
