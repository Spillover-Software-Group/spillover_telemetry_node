// Requests whose addresses carry a query and a fragment: out through node:http and through fetch,
// answered and refused, out of a job and out of an incoming request. Then errors reported beside
// them, one of which quotes an address, and a job that fails with such an error.
import { once } from "node:events";
import { createServer, get } from "node:http";
import * as Sentry from "@sentry/node";
import { flushTelemetry, runJob } from "../../src/index.js";

const { FIXTURE_TARGET: target, FIXTURE_REFUSING: refusing } = process.env;

// "token" is a name Sentry hides by itself, "contact" and "note" are not. An apostrophe is legal in
// an address and must not end it.
const QUERY =
  "?token=PLANTED-TOKEN&note=it's%20PLANTED-NOTE&contact=PLANTED-CONTACT#PLANTED-PLACE";

function getOverHttp(url) {
  return new Promise((resolve, reject) => {
    get(url, (response) => response.resume().on("end", resolve)).on(
      "error",
      reject,
    );
  });
}

const server = createServer(async (_request, response) => {
  await getOverHttp(`${target}/from-a-request${QUERY}`);
  Sentry.captureException(new Error("failed inside a request"));
  response.end("ok");
});
server.listen(0, "127.0.0.1");
await once(server, "listening");

await runJob({ queue: "google", name: "reviews.fetch", id: "9" }, async () => {
  await getOverHttp(`${target}/over-http${QUERY}`);
  await fetch(`${target}/over-fetch${QUERY}`).then((r) => r.text());
  await getOverHttp(`${refusing}/refused${QUERY}`).catch(() => undefined);
  await fetch(`${refusing}/refused${QUERY}`).catch(() => undefined);
  Sentry.captureException(
    new Error(`request to ${target}/quoted${QUERY} failed`),
  );
  Sentry.captureException(
    new Error(`socket to wss://example.net/quoted${QUERY} closed`),
  );
});

await runJob({ queue: "google", name: "reviews.reply", id: "10" }, () =>
  Promise.reject(new Error(`request to ${target}/quoted${QUERY} failed`)),
).catch(() => undefined);

await fetch(`http://127.0.0.1:${server.address().port}/incoming${QUERY}`).then(
  (response) => response.text(),
);

server.close();
await flushTelemetry();
