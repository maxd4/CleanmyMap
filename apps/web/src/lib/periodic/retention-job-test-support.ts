import { vi } from "vitest";

type ClientSetter = { mockReturnValue: (client: { rpc: ReturnType<typeof vi.fn> }) => unknown };

function stubRetentionRpc(clientSetter: ClientSetter, response: unknown) {
  const rpc = vi.fn().mockResolvedValue(response);
  clientSetter.mockReturnValue({ rpc });
  return rpc;
}

export function stubMissingRetentionRpc(clientSetter: ClientSetter, rpcName: string) {
  return stubRetentionRpc(clientSetter, {
    data: null,
    error: {
      code: "PGRST202",
      message: `Could not find the function public.${rpcName} in the schema cache`,
    },
  });
}
