// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {RuntimeKernel} from "../../care/RuntimeKernel.sol";
import {DomainKeyedRegistry} from "../../baselines/DomainKeyedRegistry.sol";
import {HierarchicalRouter} from "../../baselines/HierarchicalRouter.sol";
import {SharedDomainRegistry} from "../../baselines/SharedDomainRegistry.sol";
import {HermeneiaPolicy} from "./HermeneiaPolicy.sol";

contract HermeneiaKernel is RuntimeKernel, HermeneiaPolicy {
    constructor(address admin, address signer_, address receiver, uint256 bps)
        RuntimeKernel(admin) HermeneiaPolicy(admin, signer_, receiver, bps) {}
}

contract HermeneiaFlat is DomainKeyedRegistry, HermeneiaPolicy {
    constructor(address admin, address signer_, address receiver, uint256 bps)
        DomainKeyedRegistry(admin) HermeneiaPolicy(admin, signer_, receiver, bps) {}
}

contract HermeneiaHierarchical is HierarchicalRouter, HermeneiaPolicy {
    constructor(address admin, SharedDomainRegistry registry, address signer_, address receiver, uint256 bps)
        HierarchicalRouter(admin, registry) HermeneiaPolicy(admin, signer_, receiver, bps) {}
}
