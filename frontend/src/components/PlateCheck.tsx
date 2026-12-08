import { useState } from "react";
import { CircleAlert, CircleCheck, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, formatTime, normalisePlate, type CarPark, type PlateCheck as PlateCheckResult } from "@/lib/api";
import { PlateBadge } from "./shared";

const ALL = "all";

export function PlateCheck({ carParks }: { carParks: CarPark[] }) {
  const [plate, setPlate] = useState("");
  const [carPark, setCarPark] = useState(ALL);
  const [result, setResult] = useState<PlateCheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    if (normalisePlate(plate).length < 2) return setError("Enter a number plate.");
    setBusy(true);
    setError(null);
    try {
      setResult(
        await api.checkPlate({ plate, car_park_id: carPark === ALL ? undefined : Number(carPark) }),
      );
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const where = carParks.find((p) => String(p.id) === carPark)?.name;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Check a car</CardTitle>
        <CardDescription>Type the plate you're looking at to see if it's paid for right now.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form onSubmit={check} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="check-plate">Number plate</Label>
            <Input
              id="check-plate"
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              placeholder="AB12 CDE"
              className="font-mono tracking-widest uppercase"
              maxLength={10}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="check-park">Car park</Label>
            <Select value={carPark} onValueChange={setCarPark}>
              <SelectTrigger id="check-park" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Any car park</SelectItem>
                {carParks.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Search />}
            Check
          </Button>
        </form>

        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        {result &&
          (result.paid ? (
            <div className="space-y-3 rounded-lg border border-success bg-success/10 p-4">
              <p className="flex items-center gap-2 font-semibold">
                <CircleCheck className="size-5 text-success" />
                <PlateBadge plate={result.plate} /> is paid for
              </p>
              <ul className="space-y-1 text-sm">
                {result.sessions.map((s) => (
                  <li key={s.id}>
                    {s.car_park_name}, until <span className="font-medium">{formatTime(s.ends_at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                <CircleAlert className="size-5 text-destructive" />
                <PlateBadge plate={result.plate} /> has no paid time{where ? ` at ${where}` : ""}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">No running ticket was found for this car.</p>
            </div>
          ))}
      </CardContent>
    </Card>
  );
}
