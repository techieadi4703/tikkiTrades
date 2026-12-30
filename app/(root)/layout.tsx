import Header from "@/components/Header";
import { SocketProvider } from "@/components/providers/SocketProvider";
import { getCurrentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import React from "react";

const layout = async ({ children }: { children: React.ReactNode }) => {
  const current = await getCurrentUser();
  if (!current) redirect("/sign-in");

  const user = {
    id: current.id,
    name: current.name,
    email: current.isGuest ? "Guest account" : current.email,
  };
  return (
    <SocketProvider>
      <main className="min-h-screen text-gray-400">
        <Header user={user} />
        <div className="container py-10">{children}</div>
      </main>
    </SocketProvider>
  );
};

export default layout;
