import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { login, PB_API_URL, PbError } from "@/lib/pocketbase";

/**
 * PocketBase answered with something other than "wrong credentials" — or not
 * at all. Kept apart from a bad password, because reporting an unreachable
 * database as "wrong e-mail or password" sends people resetting passwords
 * that were never the problem.
 */
class PocketBaseUnavailable extends CredentialsSignin {
  code = "pocketbase_unavailable";
}

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      name: string;
      username: string;
      email: string;
      /** PocketBase auth token, replayed on every write this user makes. */
      pbToken: string;
      /** Account is limited to the orders it created. */
      selfOnly: boolean;
    };
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    id: string;
    username: string;
    pbToken: string;
    selfOnly: boolean;
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  // Self-hosted behind a reverse proxy the request host is not localhost, and
  // Auth.js rejects it unless told to trust it.
  trustHost: true,
  session: { strategy: "jwt" },
  pages: { signIn: "/prijava" },
  providers: [
    Credentials({
      credentials: {
        identity: { label: "E-mail", type: "text" },
        password: { label: "Lozinka", type: "password" },
      },
      authorize: async (credentials) => {
        const identity = credentials?.identity as string | undefined;
        const password = credentials?.password as string | undefined;
        if (!identity || !password) return null;

        try {
          // PocketBase is the only password authority; this app never stores
          // or hashes one of its own.
          const { token, record } = await login(identity, password);
          return {
            id: record.id,
            name: record.name || record.username,
            email: record.email,
            username: record.username,
            pbToken: token,
            selfOnly: Boolean(record.selfCreatedOrdersOnly),
          };
        } catch (error) {
          // 400 is PocketBase's own "Failed to authenticate.": a real wrong
          // e-mail or password. Anything else — a network failure, a proxy's
          // HTML error page, a 403 from a firewall — is logged with the
          // address used, never the password.
          if (error instanceof PbError && error.status === 400) return null;
          console.error(
            `[auth] PocketBase sign-in failed at ${PB_API_URL}:`,
            error instanceof PbError
              ? `${error.status} ${error.message} ${JSON.stringify(error.data)?.slice(0, 300)}`
              : error,
          );
          throw new PocketBaseUnavailable();
        }
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        const u = user as unknown as {
          id: string;
          username: string;
          pbToken: string;
          selfOnly: boolean;
        };
        token.id = u.id;
        token.username = u.username;
        token.pbToken = u.pbToken;
        token.selfOnly = u.selfOnly;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id;
      session.user.username = token.username;
      session.user.pbToken = token.pbToken;
      session.user.selfOnly = token.selfOnly;
      session.user.name = token.name ?? session.user.name;
      return session;
    },
  },
});
