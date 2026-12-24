import { Ahead } from "@/components/host/Ahead";
import { TvMenu } from "@/components/host/TvMenu";

export default function HomePage() {
  return (
    <div style={{ position: "relative", height: "100dvh", overflow: "hidden" }}>
      <Ahead />
      <TvMenu />
    </div>
  );
}
