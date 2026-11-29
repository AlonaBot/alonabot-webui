# alonabot-webui 0.3.3 (unreleased)

### Added

- Component configuration now uses Save changes → Apply, applies hot changes or restarts according to effective field differences, and shows the actual result. Unresolved results can be checked using the original operation.

### Fixed

- Model and development configuration saves confirm application before reporting success and retain pending configuration on failure. Saving another draft clears the previous success message.

### Upgrade

- Requires the paired Core configuration revision, apply, and operation query endpoints described in [configuration update RFC #356](https://github.com/AlonaBot/AlonaBot/issues/356).
