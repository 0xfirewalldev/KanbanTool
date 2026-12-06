import React from "react";
import VertexIcon from "@/components/logo/Vertex";

export default function TeamsParentLoading() {
  return (
    <section className="flex min-h-[calc(100vh-56px)] items-center justify-center bg-background px-4 py-12 md:min-h-screen">
      <div className="flex w-full max-w-md animate-pulse flex-col items-center justify-center rounded-xl border border-zinc-200/80 bg-white p-6 py-16 shadow-[0_1px_2px_rgba(16,16,24,0.04)]">
        <VertexIcon size={40} className="animate-spin text-zinc-300 mb-4" />
        <div className="h-6 w-48 bg-zinc-200 rounded-md mb-2"></div>
        <div className="h-4 w-32 bg-zinc-200 rounded-md"></div>
      </div>
    </section>
  );
}
