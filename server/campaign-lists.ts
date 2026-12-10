/**
 * Wallets kept out of a Gifted Stock campaign task (DECISIONS §49, update 10 Dec 2026): a campaign's task URL names
 * a list with `?exclude=<name>`, and a wallet on it gets "not eligible" instead of "done", whatever it bought.
 *
 * `winners-2026-12`: the 25 wallets that won a prize in the first campaign, from Gifted Stock's results.
 * Lowercase 0x addresses. These are public onchain; the repo is private.
 */
export const CAMPAIGN_EXCLUDE: Record<string, readonly string[]> = {
  'winners-2026-12': [
    // Gifted Stock's winners list for the first campaign, ranks 1–25 (Ramit, 10 Dec 2026).
    '0xbe3ebea8fb2f3fe5edabc697e8fd5d57e6638f51', // 1
    '0x7beda57074aa917ff0993fb329e16c2c188baf08', // 2
    '0x6471c3793e004113391bc55d3d9df91802c5d097', // 3 miraz.base.eth
    '0x8615be37515736d524e763bf84e4fddb42872f11', // 4
    '0x9367d106e927b0b6f5ecee2643064f1ca59e04b7', // 5
    '0x64eed4cfc0237416235672150c7d31c8e92f0677', // 6
    '0xbd8021c31684b11e277a123089336f8b0dd1dfdb', // 7
    '0xb8bb56fef64f3eeb57c619e4fa420ac51b090b55', // 8
    '0xdde3a077551df00dfe724747fe44c819e3f77c64', // 9
    '0x30ecfc0af2c322e475ee0a2be8f21fff2721b3f1', // 10
    '0xa39d6697bb7867cccdac1f7db337c3d24470b60b', // 11
    '0x60d457e17cc8ca01763d3bb9693b939424647add', // 12
    '0x55af6f9ce512853f4b694e80ee9f7688523385a7', // 13
    '0x832ba62cdbb48bdbad94e5163f0432bbee07bd29', // 14
    '0xb46c5d2ebc83e313909dd56c60cfb63c63d48c29', // 15
    '0xd8ed3f96540ffdc33540d6c748e724c695d06487', // 16 thanku.base.eth
    '0xa0faddebfd42f9ba2957bac31205035e7b0458fa', // 17
    '0x893ffcc5470cfa1f29f665eef98634c1dfe7a5b9', // 18
    '0xd7f818d0fa6e37d5421e257f9b349af12488abd4', // 19
    '0x3685dc1dfa580cdd75134f812deb3642945b7fca', // 20
    '0xfdd5578f78ff334df7b2fcbbb8792a71227653fb', // 21
    '0x4ae0ba77b88ede3e3905d76b2e58bbfa5d000512', // 22
    '0x9a49e6e7bb0c1b30d1b80d1e88f8dd0e8142b60b', // 23
    '0x2bfc480709159ce3c93cf51b8d755381f75f2e50', // 24
    '0x70d9b2084d24823789073d3732a327b2c18a7e6f', // 25 ali.base.eth
  ],
}

/** The list a task URL names, as a set, or null when there is no such list. */
export function excludeList(name: string): ReadonlySet<string> | null {
  const list = CAMPAIGN_EXCLUDE[name]
  return list ? new Set(list.map((w) => w.toLowerCase())) : null
}
