import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ConsoleEmailSender,
  LocalAuthProvider,
  LocalFsStorage,
  MemoryAuthStore,
  MemoryCache,
  MemoryEmailSender,
  MemoryJobQueue,
  NoopScanner,
} from "../src/index.ts";
import { authContract, cacheContract, localAuthStoreContract, queueContract, scannerContract, storageContract } from "../src/testing/index.ts";

const SECRET = "x".repeat(40);

storageContract("local-fs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nexus-storage-"));
  return {
    storage: new LocalFsStorage({ rootDir: dir, publicBaseUrl: "http://localhost:3000", signingSecret: SECRET }),
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
});

queueContract("memory", async (clock) => ({
  queue: new MemoryJobQueue({ now: () => clock.now }),
  cleanup: async () => {},
}));

scannerContract("noop", async () => ({
  scanner: new NoopScanner({ iUnderstandThisDoesNotScan: true }, { NODE_ENV: "test" }),
  infected: null,
  cleanup: async () => {},
}));

cacheContract("memory", async (clock) => ({
  cache: new MemoryCache({ now: () => clock.now }),
  cleanup: async () => {},
}));

authContract("local", async (clock) => {
  const email = new MemoryEmailSender();
  const auth = new LocalAuthProvider({
    store: new MemoryAuthStore(),
    email,
    appBaseUrl: "http://localhost:3000",
    scryptN: 2 ** 10, // tests only; production default is 2**15
    now: () => clock.now,
  });
  return {
    auth,
    lastToken(to) {
      const msg = [...email.sent].reverse().find((m) => m.to === to);
      const token = msg && /token=([\w-]+)/.exec(msg.text)?.[1];
      if (!token) throw new Error(`no token emailed to ${to}`);
      return token;
    },
    cleanup: async () => {},
  };
});

// Referenced so the console adapter is exercised by its own test file.
void ConsoleEmailSender;

localAuthStoreContract("memory store", async () => ({ store: new MemoryAuthStore(), cleanup: async () => {} }));
