# Optional build dependency notices

The npm manifests for the two compiler platform packages and the N-API WASM runtime identify MIT and the upstream repositories. The installed artifacts lack a license or notice file at the package root. These copies come from the exact npm `gitHead` revisions.

| Package | Revision and notice |
|---|---|
| `@solidjs/compiler-darwin-arm64@2.0.5`, `@solidjs/compiler-wasm32-wasi@2.0.5` | [Solid compiler MIT notice](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/LICENSE) |
| `@napi-rs/wasm-runtime@1.3.1` | [N-API WASM runtime MIT notices](https://github.com/napi-rs/napi-rs/blob/b30d87092cebff45615cafcdbfa66f757a133591/LICENSE) |

The package lock records platform dependencies and license identifiers. Retain the applicable notices for redistributed artifacts. The compiler and its optional runtime packages are build dependencies.
