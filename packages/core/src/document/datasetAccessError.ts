/**
 * The dataset's ACL request succeeded but granted the signed-in account
 * nothing, so every read from the dataset would be rejected. The API doesn't
 * say why: the account may not be a member of the project, or its role may
 * have no permissions on this dataset.
 *
 * @internal
 */
export class DatasetAccessError extends Error {
  readonly projectId: string
  readonly dataset: string

  constructor({projectId, dataset}: {projectId: string; dataset: string}) {
    super(`You don't have access to dataset \`${dataset}\` in project \`${projectId}\`.`)
    this.name = 'DatasetAccessError'
    this.projectId = projectId
    this.dataset = dataset
  }
}
