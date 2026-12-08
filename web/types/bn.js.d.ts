// bn.js ships without type declarations; the app only constructs u64 arguments with it.
declare module "bn.js" {
  const BN: any;
  export default BN;
}
