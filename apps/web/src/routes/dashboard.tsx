import { ROUTES } from "@orbit/shared";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function Dashboard() {
  return (
    <div>
      <h1 className="text-3xl font-bold">Your applications</h1>
      <p className="mt-2 text-muted-foreground">
        Applications your organisation has activated will appear here.
      </p>
      <Link to={ROUTES.travel} className="mt-6 block max-w-sm">
        <Card className="hover:bg-muted">
          <CardHeader>
            <CardTitle>ORBIT Travel</CardTitle>
          </CardHeader>
          <CardContent>
            Enquiries, itineraries, quotations and bookings for travel companies.
          </CardContent>
        </Card>
      </Link>
    </div>
  );
}
