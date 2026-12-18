import Lake
open Lake DSL

package helix_bounded_soundness where

@[default_target]
lean_lib BoundedSoundness where
  roots := #[`BoundedSoundness]
