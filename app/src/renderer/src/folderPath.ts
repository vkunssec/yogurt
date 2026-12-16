import { useContext } from 'react'
import { WorkspaceFolders } from './folders'
import { folderPathName } from '../../shared/folderTree'

/** "Acme / Project 1" for a subfolder, the plain name otherwise: what tells two folders called the same apart */
export function useFolderPathName(id: string | undefined, name: string) {
  const folders = useContext(WorkspaceFolders)
  return (id && folders && folderPathName(folders, id)) || name
}
