import { useEffect, useState } from "react";
import { Clock, Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { api, formatDuration, formatMoney, formatTime, normalisePlate, type CarPark, type Quote } from "@/lib/api";
import { CardNumberField, DurationPicker, cardDigits } from "./shared";

export function ParkForm({
  carParks,
  lastPlate,
  onPaid,
}: {
  carParks: CarPark[];
  lastPlate: string;
  onPaid: () => void;
}) {
  const [carParkId, setCarParkId] = useState<number | null>(null);
  const [plate, setPlate] = useState(lastPlate);
  const [minutes, setMinutes] = useState(60);
  const [card, setCard] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const park = carParks.find((p) => p.id === carParkId) ?? null;
  const maxMinutes = park ? park.max_hours * 60 : 0;

  useEffect(() => setPlate((p) => p || lastPlate), [lastPlate]);

  // Keep the chosen time within the car park's limit.
  useEffect(() => {
    if (park && minutes > maxMinutes) setMinutes(Math.min(60, maxMinutes));
  }, [park, maxMinutes, minutes]);

  // The price always comes from the server, so it matches what is charged.
  useEffect(() => {
    if (!park) return setQuote(null);
    let cancelled = false;
    setQuoteError(null);
    api
      .quote({ car_park_id: park.id, minutes })
      .then((q) => !cancelled && setQuote(q))
      .catch((e) => !cancelled && (setQuote(null), setQuoteError(e.message)));
    return () => {
      cancelled = true;
    };
  }, [park, minutes]);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (!park) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.pay({
        car_park_id: park.id,
        plate: normalisePlate(plate),
        minutes,
        card_number: cardDigits(card),
      });
      toast.success(`Paid ${formatMoney(res.amount_cents)}. ${res.session.plate} is parked until ${formatTime(res.session.ends_at)}.`);
      setCard("");
      onPaid();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const endsAt = Date.now() + minutes * 60_000;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pay for parking</CardTitle>
        <CardDescription>Pick where you are, how long you need, and pay. Your ticket starts straight away.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={pay} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="car-park">Car park</Label>
            <Select value={carParkId ? String(carParkId) : ""} onValueChange={(v) => setCarParkId(Number(v))}>
              <SelectTrigger id="car-park" className="w-full">
                <SelectValue placeholder="Choose a car park" />
              </SelectTrigger>
              <SelectContent>
                {carParks.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name} · {formatMoney(p.hourly_rate_cents)}/hr
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {park && (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3" />
                  {park.address} · zone {park.zone_code}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" />
                  Max stay {park.max_hours} hr
                </span>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="plate">Number plate</Label>
            <Input
              id="plate"
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              placeholder="AB12 CDE"
              className="font-mono tracking-widest uppercase"
              maxLength={10}
              required
            />
          </div>

          {park && (
            <div className="space-y-2">
              <Label>How long</Label>
              <DurationPicker maxMinutes={maxMinutes} value={minutes} onChange={setMinutes} />
            </div>
          )}

          <CardNumberField id="card" value={card} onChange={setCard} />

          <Separator />

          <div className="flex items-end justify-between gap-4">
            <div className="text-sm">
              {quote ? (
                <>
                  <p className="text-2xl font-semibold tabular-nums">{formatMoney(quote.amount_cents)}</p>
                  <p className="text-muted-foreground">
                    {formatDuration(minutes)}, until about {formatTime(endsAt)}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">{quoteError ?? "Choose a car park to see the price."}</p>
              )}
            </div>
            <Button type="submit" size="lg" disabled={!park || !quote || busy}>
              {busy && <Loader2 className="animate-spin" />}
              {quote ? `Pay ${formatMoney(quote.amount_cents)}` : "Pay"}
            </Button>
          </div>

          {error && (
            <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
