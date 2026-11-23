/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base Builder Code (bc_…) from dashboard.base.org; appended to every transaction as an ERC-8021 suffix. */
  readonly VITE_BUILDER_CODE?: string
}
