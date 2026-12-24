import Link from "next/link";
import { Button } from "@abeta.dev/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@abeta.dev/ui/card";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center px-6 py-12">
      <Card className="w-full">
        <CardHeader>
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            404 · Not Found
          </p>
          <CardTitle>Settlement route not found</CardTitle>
          <CardDescription>
            The requested vendor settlement page does not exist or has been moved.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button asChild size="sm" debounceSec={false} className="min-h-11 sm:min-h-9">
            <Link href="/">Return to Vendor Checkout</Link>
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
