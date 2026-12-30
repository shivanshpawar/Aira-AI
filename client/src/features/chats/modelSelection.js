export const selectDefaults = (catalog, selection) => {
  const providers = catalog?.providers || []
  const option = providers.find(({ id }) => id === selection?.provider) || providers[0]
  if (!option) return null
  const model = option.models.some(({ id }) => id === selection?.model) ? selection.model : option.defaultModel
  return { provider: option.id, model }
}
