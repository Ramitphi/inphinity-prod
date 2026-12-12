import { describe, expect, test } from 'bun:test'
import { concat, encodeFunctionData, pad, type Address, type Hex } from 'viem'
import { entryPoint07Abi, entryPoint07Address } from 'viem/account-abstraction'
import { Attribution } from 'ox/erc8021'
import { carriesBuilderCode } from './attribution'

const CODE = Attribution.toDataSuffix({ codes: ['bc_c8vbycik'] })
const ME = '0x8702d628eb5f85A780220896c57a9ef8E07D06C6' as Address
const OTHER = '0x00000000000000000000000000000000000b0b00' as Address
const op = (sender: Address, callData: Hex) => ({
  sender, nonce: 0n, initCode: '0x' as Hex, callData, accountGasLimits: pad('0x01'), preVerificationGas: 1n,
  gasFees: pad('0x01'), paymasterAndData: '0x' as Hex, signature: '0x' as Hex,
})
const bundle = (...ops: ReturnType<typeof op>[]) => ({
  to: entryPoint07Address as Address,
  input: encodeFunctionData({ abi: entryPoint07Abi, functionName: 'handleOps', args: [ops, OTHER] }),
})

describe('carriesBuilderCode', () => {
  test('a plain transaction with the code at the end', () => {
    expect(carriesBuilderCode({ to: OTHER, input: concat(['0xa9059cbb', CODE]) }, ME, CODE)).toBe(true)
    expect(carriesBuilderCode({ to: OTHER, input: '0xa9059cbb' }, ME, CODE)).toBe(false)
  })
  test('a 4337 bundle: the code at the end of our user operation (how Privy sponsors, 12 Dec)', () => {
    expect(carriesBuilderCode(bundle(op(ME, concat(['0xe9ae5c53', CODE]))), ME, CODE)).toBe(true)
  })
  test('a bundle where our operation has no code, or only someone else\'s has it', () => {
    expect(carriesBuilderCode(bundle(op(ME, '0xe9ae5c53')), ME, CODE)).toBe(false)
    expect(carriesBuilderCode(bundle(op(ME, '0xe9ae5c53'), op(OTHER, concat(['0x01', CODE]))), ME, CODE)).toBe(false)
  })
  test('garbage sent to the EntryPoint is not a match', () => {
    expect(carriesBuilderCode({ to: entryPoint07Address, input: '0xdeadbeef' }, ME, CODE)).toBe(false)
  })
})
