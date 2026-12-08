import { useCallback, useEffect, useState } from "react";
import { CircleParking, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuthScreen } from "@/components/AuthScreen";
import { ParkForm } from "@/components/ParkForm";
import { PlateCheck } from "@/components/PlateCheck";
import { ActiveTickets, TicketHistory } from "@/components/Tickets";
import { api, getToken, setToken, type CarPark, type Ticket, type User } from "@/lib/api";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(() => Boolean(getToken()));

  // Restore a saved sign-in.
  useEffect(() => {
    if (!getToken()) return;
    api
      .me()
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  function signOut() {
    setToken(null);
    setUser(null);
  }

  return (
    <>
      {checking ? (
        <div className="flex min-h-svh items-center justify-center">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : user ? (
        <Home user={user} onSignOut={signOut} />
      ) : (
        <AuthScreen onSignedIn={setUser} />
      )}
      <Toaster position="top-center" richColors />
    </>
  );
}

function Home({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [carParks, setCarParks] = useState<CarPark[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const isAttendant = user.role === "attendant";

  const loadTickets = useCallback(() => {
    api
      .tickets()
      .then(setTickets)
      .catch((e) => setLoadError(e.message));
  }, []);

  useEffect(() => {
    api
      .carParks()
      .then(setCarParks)
      .catch((e) => setLoadError(e.message));
    loadTickets();
  }, [loadTickets]);

  const lastPlate = tickets?.[0]?.plate ?? "";
  const firstName = user.name.split(" ")[0];

  return (
    <div className="min-h-svh bg-muted/40">
      <header className="sticky top-0 z-10 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-2 px-4">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <CircleParking className="size-5" />
          </div>
          <span className="font-semibold">Pay &amp; Park</span>
          <span className="ml-auto hidden text-sm text-muted-foreground sm:inline">
            {user.name}
            {isAttendant && " · Attendant"}
          </span>
          <Button variant="ghost" size="sm" onClick={onSignOut} className="ml-auto sm:ml-0">
            <LogOut />
            Sign out
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-6 px-4 py-6">
        {loadError && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {loadError}
          </p>
        )}

        <Tabs defaultValue={isAttendant ? "check" : "park"}>
          <TabsList className="w-full">
            <TabsTrigger value="park">Park</TabsTrigger>
            <TabsTrigger value="history">My tickets</TabsTrigger>
            {isAttendant && <TabsTrigger value="check">Check a car</TabsTrigger>}
          </TabsList>

          <TabsContent value="park" className="mt-4 space-y-6">
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Hi {firstName}, here's what's parked</h2>
              {tickets ? <ActiveTickets tickets={tickets} onChange={loadTickets} /> : <Skeleton className="h-32" />}
            </section>
            {carParks ? (
              <ParkForm carParks={carParks} lastPlate={lastPlate} onPaid={loadTickets} />
            ) : (
              <Skeleton className="h-96" />
            )}
          </TabsContent>

          <TabsContent value="history" className="mt-4 space-y-6">
            {tickets ? (
              <>
                <ActiveTickets tickets={tickets} onChange={loadTickets} />
                <TicketHistory tickets={tickets} />
              </>
            ) : (
              <Skeleton className="h-64" />
            )}
          </TabsContent>

          {isAttendant && (
            <TabsContent value="check" className="mt-4">
              {carParks ? <PlateCheck carParks={carParks} /> : <Skeleton className="h-64" />}
            </TabsContent>
          )}
        </Tabs>
      </main>
    </div>
  );
}
