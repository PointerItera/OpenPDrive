package manager

import (
	"context"
	"github.com/cloudreve/Cloudreve/v4/pkg/filemanager/fs"
	"github.com/stretchr/testify/require"
	"testing"
)

func TestFolderMark(t *testing.T) {
	m := new(manager)
	p := fs.MetadataPatch{Key: "customize:folder_mark", Value: "work"}
	validated, err := m.validateMetadata(context.Background(), p)
	require.NoError(t, err)
	require.True(t, validated[0].UpdateModifiedAt)
	p.Value = "other"
	_, err = m.validateMetadata(context.Background(), p)
	require.Error(t, err)
	p.Remove = true
	_, err = m.validateMetadata(context.Background(), p)
	require.NoError(t, err)
}
