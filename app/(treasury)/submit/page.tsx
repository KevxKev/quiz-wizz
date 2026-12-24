"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { Scriptorium } from "@/components/treasury/Scriptorium";

export default function SubmitPage() {
  return <Suspense><Desk /></Suspense>;
}

function Desk() {
  const id = useSearchParams().get("edit");
  return <Scriptorium key={id ?? "new"} id={id} />;
}
