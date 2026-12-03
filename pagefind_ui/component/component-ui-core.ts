// Export only required APIs from the instance manager rather than the index
// file to avoid defining every component, as they are imported individually.
export {
  getInstanceManager,
  configureInstance,
  registerTranslations,
} from "./components/instance-manager";

export { Instance } from "./core/instance";
export type * from "./types";
