// @vitest-environment jsdom
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { configureAxe } from "vitest-axe";
import * as matchers from "vitest-axe/matchers";

expect.extend(matchers);

// jsdom has no layout engine, so colour contrast cannot be computed here.
const axe = configureAxe({
  runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
  rules: { "color-contrast": { enabled: false } },
});

const { ADDRESS, DROP_ADDRESS, RECEIPT_ADDRESS, state } = vi.hoisted(() => ({
  ADDRESS: "11111111111111111111111111111112",
  DROP_ADDRESS: "11111111111111111111111111111113",
  RECEIPT_ADDRESS: "11111111111111111111111111111114",
  state: {
    session: null as null | { user: { walletAddress: string } },
    feedRows: [] as unknown[],
    checkKind: "valid" as "valid" | "invalid" | "unavailable",
  },
}));

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/auth", () => ({ auth: async () => state.session }));
vi.mock("@/lib/log", () => ({
  log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/db", () => ({
  dbTry: async (_label: string, fn: () => Promise<unknown>) => ({
    ok: true,
    value: await fn(),
  }),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    drop: {
      findMany: vi.fn(async () => state.feedRows),
      findUnique: vi.fn(async () => ({ title: "Demo event" })),
      update: vi.fn(async () => ({})),
    },
    verificationProof: { findFirst: vi.fn(async () => ({})) },
  },
}));
vi.mock("@/lib/solana-server", () => ({ getConnection: () => ({}) }));
vi.mock("@/lib/solana", () => ({
  programId: () => ({ equals: () => true }),
  toPublicKey: (v: string) => v,
  readAccount: vi.fn(async () => {
    if (state.checkKind === "unavailable") throw new Error("rpc down");
    if (state.checkKind === "invalid") return null;
    return { owner: { equals: () => true }, data: Buffer.alloc(0) };
  }),
}));
vi.mock("@/lib/program-client", () => ({
  fetchDropByAddress: vi.fn(async () => ({
    slug: "demo",
    address: { toBase58: () => DROP_ADDRESS },
    claimedCount: 10,
    humansVerifiedCount: 7,
    botsBlockedCount: 3,
    cashbackPoolLamports: 0n,
    closedAt: 0n,
  })),
  decodeClaimReceipt: vi.fn(() => ({ drop: DROP_ADDRESS })),
  fetchConfig: vi.fn(async () => ({ demoMode: false })),
  buildCreateDropInstruction: vi.fn(),
  buildRefundHumanityBondInstruction: vi.fn(),
}));
vi.mock("@/lib/passport", () => ({
  fetchPassportChain: vi.fn(async () => ({
    passes: [
      {
        receipt: {
          address: { toBase58: () => RECEIPT_ADDRESS },
          claimedAt: 1_700_000_000n,
          isSurge: true,
          cashbackClaimed: false,
        },
        drop: {
          slug: "demo",
          dropType: 1,
          closedAt: 1_700_000_100n,
          address: { toBase58: () => DROP_ADDRESS },
          creator: { toBase58: () => ADDRESS },
        },
        verdict: "VERIFIED_HUMAN",
      },
    ],
    bonds: [
      {
        address: "11111111111111111111111111111115",
        drop: DROP_ADDRESS,
        lamports: 100_000_000n,
        stakedAt: 1_700_000_000,
        unlockTimestamp: 4_000_000_000,
      },
    ],
  })),
}));
vi.mock("@/lib/verify", () => ({
  CALL_SELECT: {},
  toSummary: () => ({
    id: "p1",
    walletAddress: ADDRESS,
    source: "WEB",
    scorerVersion: "1",
    score: 82,
    verdict: "VERIFIED_HUMAN",
    plainStatus: "Verified Human",
    referenceTime: 1_700_000_000,
    requestedAt: "2025-01-01T00:00:00.000Z",
    completedAt: "2025-01-01T00:00:01.000Z",
    calls: [],
    auditTrail: {
      scorerVersion: "1",
      referenceTime: 1_700_000_000,
      pillars: {
        p1: { applied: 30, range: [0, 40] },
        p2: { applied: 20, range: [0, 30] },
        p3: { applied: 32, range: [0, 30] },
      },
      inputs: { holdings: { liquid: [] } },
    },
    notAvailable: [],
  }),
}));
vi.mock("@/app/actions", () => ({ signOutAction: vi.fn() }));
vi.mock("@solana/wallet-adapter-react", () => ({
  useWallet: () => ({
    publicKey: null,
    signMessage: undefined,
    signTransaction: undefined,
    sendTransaction: vi.fn(),
    connected: false,
    connecting: false,
  }),
  useConnection: () => ({
    connection: {
      getBalance: vi.fn().mockResolvedValue(10_000_000_000),
      getMinimumBalanceForRentExemption: vi.fn().mockResolvedValue(2_000_000),
    },
  }),
}));
vi.mock("@solana/wallet-adapter-react-ui", () => ({
  WalletMultiButton: () => <button type="button">Select Wallet</button>,
}));
vi.mock("next-auth/react", () => ({
  signIn: vi.fn().mockResolvedValue({ ok: true }),
  getSession: vi.fn().mockResolvedValue({ user: { walletAddress: ADDRESS } }),
}));

import Home from "./page";
import CreatePage from "./create/page";
import PassportPage from "./passport/page";
import PrivacyPage from "./privacy/page";
import ConnectPage from "./connect/page";
import CheckPage from "./check/[receipt]/page";
import { Footer } from "@/components/Footer";

/**
 * Pages are called directly (they are sync server components). React cannot resolve an async server component in a client render, so each async
 * component in the tree is awaited here and its output rendered in its place.
 */
async function resolveTree(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveTree));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: ReactNode }>;
  const type = el.type as unknown;
  if (typeof type === "function" && type.constructor.name === "AsyncFunction") {
    const out = await (type as (p: object) => Promise<ReactNode>)(el.props);
    return resolveTree(out);
  }
  const children = el.props.children;
  if (children === undefined) return el;
  const resolved = await resolveTree(children);
  return Array.isArray(resolved)
    ? cloneElement(el, undefined, ...resolved)
    : cloneElement(el, undefined, resolved);
}

async function renderPage(page: ReactNode) {
  const tree = await resolveTree(
    <>
      {page}
      <Footer />
    </>,
  );
  return render(<>{tree}</>);
}

beforeAll(() => {
  // jsdom lacks the dialog methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

beforeEach(() => {
  state.session = null;
  state.feedRows = [];
  state.checkKind = "valid";
});
afterEach(cleanup);

describe("page accessibility (wcag2a, wcag2aa)", () => {
  it("/ has no violations with live drops", async () => {
    state.feedRows = [
      {
        id: "d1",
        slug: "demo",
        title: "Demo event",
        type: "EVENT_PASS",
        maxSupply: 50,
        onchainAddress: DROP_ADDRESS,
        lastChainState: null,
        lastChainReadAt: null,
      },
      {
        id: "d2",
        slug: "list",
        title: "Demo waitlist",
        type: "WAITLIST",
        maxSupply: 10,
        onchainAddress: null,
        lastChainState: null,
        lastChainReadAt: null,
      },
    ];
    const { container } = await renderPage(Home());
    await screen.findByRole("heading", { level: 3, name: "Demo event" });
    await screen.findByRole("heading", { level: 2, name: "Bot test" });
    await screen.findByRole("combobox", { name: "Drop to test" });
    await screen.findByRole("button", { name: "Simulate Bot Attack" });
    expect(await axe(container)).toHaveNoViolations();
  });

  it("/ has no violations when there are no drops", async () => {
    const { container } = await renderPage(Home());
    await screen.findByText("No drops yet.");
    await screen.findByRole("heading", { level: 2, name: "Bot test" });
    expect(await axe(container)).toHaveNoViolations();
  });

  it("/create has no violations for a signed-in creator", async () => {
    state.session = { user: { walletAddress: ADDRESS } };
    const { container } = await renderPage(CreatePage());
    await screen.findByRole("button", { name: "Create drop" });
    expect(await axe(container)).toHaveNoViolations();
  });

  it("/create shows the token price guide checkbox only for event passes, with no violations", async () => {
    state.session = { user: { walletAddress: ADDRESS } };
    const { container } = await renderPage(CreatePage());
    await screen.findByRole("button", { name: "Create drop" });
    expect(screen.queryByLabelText(/Show token price guides/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Anti-Scalper Event/ }));
    const box = await screen.findByLabelText(/Show token price guides/);
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(await axe(container)).toHaveNoViolations();
  });

  it("/passport has no violations with passes and deposits", async () => {
    state.session = { user: { walletAddress: ADDRESS } };
    const { container } = await renderPage(PassportPage());
    await screen.findByRole("heading", { name: "Your passes" });
    await screen.findByRole("heading", { name: "Refundable deposits" });
    await waitFor(() =>
      expect(container.querySelector("canvas, img, svg")).toBeTruthy(),
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it("/privacy has no violations", async () => {
    const { container } = await renderPage(PrivacyPage());
    await screen.findByRole("heading", { level: 1, name: "Privacy" });
    expect(await axe(container)).toHaveNoViolations();
  });

  it("/connect has no violations", async () => {
    const { container } = await renderPage(
      ConnectPage({ searchParams: Promise.resolve({}) }),
    );
    await screen.findByRole("button", { name: "Sign in" });
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each([
    ["valid", /Valid pass for/],
    ["invalid", /Not valid/],
    ["unavailable", /couldn't check this pass/],
  ] as const)(
    "/check/[receipt] has no violations for a %s receipt",
    async (kind, heading) => {
      state.checkKind = kind;
      const { container } = await renderPage(
        CheckPage({
          params: Promise.resolve({ receipt: RECEIPT_ADDRESS }),
          searchParams: Promise.resolve({}),
        }),
      );
      await screen.findByRole("heading", { level: 1, name: heading });
      expect(await axe(container)).toHaveNoViolations();
    },
  );
});
