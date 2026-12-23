import {ResourceProvider} from '@sanity/sdk-react'
import {type JSX} from 'react'
import {Route, Routes} from 'react-router'

import Framed from './Comlink/Framed'
import ParentApp from './Comlink/ParentApp'
import {CommentsRoute} from './Comments/CommentsRoute'
import {LegacyCommentsRoute} from './Comments/legacy/LegacyCommentsRoute'
import {DocumentDashboardInteractionsRoute} from './DocumentCollection/DocumentDashboardInteractionsRoute'
import {DocumentEditorRoute} from './DocumentCollection/DocumentEditorRoute'
import {DocumentGridRoute} from './DocumentCollection/DocumentGridRoute'
import {DocumentListRoute} from './DocumentCollection/DocumentListRoute'
import {DocumentProjectionRoute} from './DocumentCollection/DocumentProjectionRoute'
import {MultiResourceRoute} from './DocumentCollection/MultiResourceRoute'
import {OrgDocumentExplorerRoute} from './DocumentCollection/OrgDocumentExplorerRoute'
import {QueryStatusRoute} from './DocumentCollection/QueryStatusRoute'
import {SearchRoute} from './DocumentCollection/SearchRoute'
import {PresenceRoute} from './Presence/PresenceRoute'
import {ProjectAuthHome} from './ProjectAuthentication/ProjectAuthHome'
import {ProtectedRoute} from './ProtectedRoute'
import {AgentActionsRoute} from './routes/AgentActionsRoute'
import {AgentResourceContextRoute} from './routes/AgentResourceContextRoute'
import {CanvasRoute} from './routes/CanvasRoute'
import {DashboardContextRoute} from './routes/DashboardContextRoute'
import {DashboardWorkspacesRoute} from './routes/DashboardWorkspacesRoute'
import {DocumentStoreEngineRoute} from './routes/DocumentStoreEngineRoute'
import {MediaLibraryRoute} from './routes/MediaLibraryRoute'
import {PerspectivesRoute} from './routes/PerspectivesRoute'
import {PortableTextCollaborationRoute} from './routes/PortableTextCollaborationRoute'
import {PortableTextRoute} from './routes/PortableTextRoute'
import {ProjectsRoute} from './routes/ProjectsRoute'
import {ReleasesRoute} from './routes/releases/ReleasesRoute'
import {StudioDemoRoute} from './routes/StudioDemoRoute'
import {TodoRoute} from './routes/TodoRoute'
import {UserDetailRoute} from './routes/UserDetailRoute'
import {UsersRoute} from './routes/UsersRoute'

const documentCollectionRoutes = [
  {
    path: 'users',
    element: <UsersRoute />,
  },
  {
    path: 'document-list',
    element: <DocumentListRoute />,
  },
  {
    path: 'document-grid',
    element: <DocumentGridRoute />,
  },
  {
    path: 'document-editor',
    element: <DocumentEditorRoute />,
  },
  {
    path: 'portable-text',
    element: <PortableTextRoute />,
  },
  {
    path: 'multi-resource',
    element: <MultiResourceRoute />,
  },
  {
    path: 'org-document-explorer',
    element: <OrgDocumentExplorerRoute />,
  },
  {
    path: 'search',
    element: <SearchRoute />,
  },
  {
    path: 'query-status',
    element: <QueryStatusRoute />,
  },
  {
    path: 'document-projection',
    element: <DocumentProjectionRoute />,
  },
  {
    path: 'document-dashboard-interactions',
    element: <DocumentDashboardInteractionsRoute />,
  },
  {
    path: 'dashboard-context',
    element: <DashboardContextRoute />,
  },
  {
    path: 'presence',
    element: <PresenceRoute />,
  },
  {
    path: 'comments',
    element: <CommentsRoute />,
  },
  {
    path: 'comments-legacy',
    element: <LegacyCommentsRoute />,
  },
  {
    path: 'portable-text-comments',
    element: <PortableTextCollaborationRoute />,
  },
  {
    path: 'media-library',
    element: <MediaLibraryRoute />,
  },
  {
    path: 'canvas',
    element: <CanvasRoute />,
  },
]

const dashboardInteractionRoutes = [
  {
    path: 'workspaces',
    element: <DashboardWorkspacesRoute />,
  },
  {
    path: 'agent-resource-context',
    element: <AgentResourceContextRoute />,
  },
]

const frameRoutes = [1, 2, 3].map((frameNum) => ({
  path: `frame${frameNum}`,
  element: <Framed />,
}))

export function AppRoutes(): JSX.Element {
  return (
    <Routes>
      <Route path="/">
        <Route element={<ProtectedRoute subPath="/" />}>
          <Route index element={<ProjectAuthHome />} />
          {documentCollectionRoutes.map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
          {dashboardInteractionRoutes.map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
          <Route
            path="agent-actions"
            element={
              <ResourceProvider projectId="vo1ysemo" dataset="production" fallback={null}>
                <AgentActionsRoute />
              </ResourceProvider>
            }
          />
          <Route path="users/:userId" element={<UserDetailRoute />} />
          <Route path="comlink-demo" element={<ParentApp />} />
          <Route path="releases" element={<ReleasesRoute />} />
          <Route path="projects" element={<ProjectsRoute />} />
          <Route path="perspectives" element={<PerspectivesRoute />} />
          <Route path="todo" element={<TodoRoute />} />
          <Route path="studio-demo" element={<StudioDemoRoute />} />
          <Route path="document-store-engine" element={<DocumentStoreEngineRoute />} />
        </Route>
        <Route path="comlink-demo">
          {frameRoutes.map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
        </Route>
      </Route>
    </Routes>
  )
}
